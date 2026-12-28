import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { Between, DataSource, Not, Repository } from 'typeorm';
import { AnomalyService, type PriceCheck } from '../anomaly/anomaly.service.js';
import { AuditService } from '../audit/audit.service.js';
import { outlierSeverity } from '../common/anomaly-rules.js';
import { deviationFromMedian, isSuspiciousPrice, median } from '../common/community-rules.js';
import { businessRules } from '../common/rules.config.js';
import { Listing, ProductVariant, Store } from '../entities/catalog.entities.js';
import { Evidence, FlagKind, PriceSubmission, SubmissionStatus } from '../entities/community.entities.js';
import { PriceObservation } from '../entities/price-observation.entity.js';
import type { SessionUser } from '../auth/session-user.js';
import type { CreateSubmissionDto } from './dto/create-submission.dto.js';
import { EvidenceStorageService, type UploadedEvidenceFile } from './evidence-storage.service.js';
import { SubmissionOutcomeService } from './submission-outcome.service.js';
import { submissionViewRelations, toSubmissionView } from './submission.view.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** C4 – Price submission with evidence and duplicate prevention. */
@Injectable()
export class SubmissionService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(PriceSubmission) private readonly submissions: Repository<PriceSubmission>,
    @InjectRepository(ProductVariant) private readonly variants: Repository<ProductVariant>,
    @InjectRepository(Store) private readonly stores: Repository<Store>,
    @InjectRepository(Listing) private readonly listings: Repository<Listing>,
    @InjectRepository(Evidence) private readonly evidence: Repository<Evidence>,
    private readonly evidenceStorage: EvidenceStorageService,
    private readonly outcome: SubmissionOutcomeService,
    @Optional() private readonly anomaly?: AnomalyService,
    @Optional() private readonly audit?: AuditService,
  ) {}

  /**
   * Steps: validate files -> check product/store/date -> 24 h duplicate guard ->
   * compare with verified median -> save files + rows -> Pending (or UnderReview if suspicious).
   */
  async create(user: SessionUser, dto: CreateSubmissionDto, files: UploadedEvidenceFile[]) {
    this.evidenceStorage.validate(files);

    const variant = await this.variants.findOne({ where: { id: dto.variantId }, relations: { product: true } });
    if (!variant) throw new NotFoundException('Product variant not found.');
    const store = await this.stores.findOne({ where: { id: dto.storeId }, relations: { channel: true } });
    if (!store) throw new NotFoundException('Store not found.');
    // P9: a deactivated store keeps its history but takes no new prices.
    if (!store.active) throw new BadRequestException(`${store.name} has been deactivated by an admin and no longer accepts new prices.`);

    const observedAt = dto.observedAt ? new Date(dto.observedAt) : new Date();
    this.assertObservedAtAllowed(observedAt, store.channel.kind);

    const listing = await this.findOrCreateListing(variant.id, store.id);
    await this.assertNotDuplicate(user.id, listing.id, observedAt);

    const referenceMedian = await this.verifiedMedian(variant.id);
    const suspicious = isSuspiciousPrice(dto.price, referenceMedian);
    const deviation = referenceMedian ? deviationFromMedian(dto.price, referenceMedian) : null;
    // P3: z-score (and isolation forest in Python) against the last 30 days of verified prices.
    const anomalyCheck: PriceCheck | null = this.anomaly ? await this.anomaly.assessVariantPrice(variant.id, dto.price) : null;
    const flagged = suspicious || Boolean(anomalyCheck?.outlier);

    // Files go to disk first; if the database step fails we delete them again.
    const storedNames: string[] = [];
    try {
      for (const file of files) storedNames.push(await this.evidenceStorage.save(file));

      const submissionId = await this.dataSource.transaction(async (manager) => {
        const submission = await manager.save(
          manager.create(PriceSubmission, {
            userId: user.id,
            listingId: listing.id,
            price: dto.price,
            observedAt,
            note: dto.note?.trim() || null,
            referenceMedian,
            deviation,
            status: SubmissionStatus.Pending,
          }),
        );

        await manager.save(
          files.map((file, index) =>
            manager.create(Evidence, {
              submissionId: submission.id,
              kind: dto.evidenceKind ?? 'receipt',
              originalName: file.originalname.slice(0, 255),
              storedName: storedNames[index],
              mimeType: file.mimetype,
              sizeBytes: file.size,
            }),
          ),
        );

        await this.audit?.record(
          {
            action: 'submission.created',
            entityType: 'submission',
            entityId: submission.id,
            actor: { id: user.id, role: user.role },
            summary: `${user.name} submitted ৳${dto.price} for ${variant.product.name} (${variant.label}) at ${store.name} with ${files.length} evidence file(s).`,
            details: { listingId: listing.id, price: dto.price, observedAt: observedAt.toISOString(), evidence: files.length, referenceMedian },
          },
          manager,
        );

        if (flagged) {
          const reasons: string[] = [];
          if (suspicious && deviation !== null) {
            reasons.push(`Price is ${Math.round(deviation * 100)}% away from the verified median of ৳${referenceMedian} (limit ${businessRules.maxPercentDeltaForFlag * 100}%).`);
          }
          if (anomalyCheck?.outlier) reasons.push(this.anomaly!.describe(anomalyCheck));
          await this.outcome.sendToModeration(
            manager,
            submission,
            reasons.join(' '),
            anomalyCheck?.outlier ? FlagKind.Anomaly : FlagKind.PriceOutlier,
            Math.max(outlierSeverity(anomalyCheck?.z ?? null), suspicious ? 2 : 1),
            { deviation, referenceMedian, ...anomalyCheck },
          );
        }
        return submission.id;
      });

      // P3: more than 10 submissions in an hour flags the account (the submission itself is kept).
      await this.anomaly?.checkBurst(user.id);
      const saved = await this.findView(submissionId);
      return {
        success: true,
        flagged,
        message: flagged
          ? 'Price submitted, but it is far from the verified median, so a moderator will review it first.'
          : 'Price submitted with evidence and queued for community verification.',
        submission: saved,
      };
    } catch (error) {
      await Promise.all(storedNames.map((name) => this.evidenceStorage.remove(name)));
      throw error;
    }
  }

  /** "My Submissions" page. */
  async listMine(userId: number) {
    const rows = await this.submissions.find({
      where: { userId },
      relations: submissionViewRelations,
      order: { createdAt: 'DESC' },
    });
    return rows.map(toSubmissionView);
  }

  async findView(id: number) {
    const submission = await this.submissions.findOne({ where: { id }, relations: submissionViewRelations });
    if (!submission) throw new NotFoundException('Submission not found.');
    return toSubmissionView(submission);
  }

  /** Data for the submission form's drop-downs. */
  async formOptions() {
    const [variants, stores] = await Promise.all([
      this.variants.find({ relations: { product: { brand: true } }, order: { product: { name: 'ASC' }, id: 'ASC' } }),
      // P9: only active stores can receive new prices.
      this.stores.find({ where: { active: true }, relations: { channel: true, region: true }, order: { name: 'ASC' } }),
    ]);
    return {
      variants: variants.map((v) => ({
        id: v.id,
        productId: v.productId,
        label: `${v.product.name} – ${v.label}`,
        brand: v.product.brand.name,
      })),
      stores: stores.map((s) => ({ id: s.id, name: s.name, channel: s.channel.name, region: s.region.name })),
    };
  }

  /** Where an evidence file lives on disk, after checking it belongs to the submission. */
  async getEvidenceFile(submissionId: number, evidenceId: number) {
    const file = await this.evidence.findOneBy({ id: evidenceId, submissionId });
    if (!file) throw new NotFoundException('Evidence file not found.');
    return { path: this.evidenceStorage.pathOf(file.storedName), mimeType: file.mimeType, originalName: file.originalName };
  }

  // ---------- rule helpers ----------

  /** Not in the future, and not older than the channel's stale limit (14 days online, 30 in store). */
  private assertObservedAtAllowed(observedAt: Date, channelKind: 'online' | 'in_store'): void {
    if (Number.isNaN(observedAt.getTime())) throw new BadRequestException('Observed date is not valid.');
    if (observedAt.getTime() > Date.now() + 5 * 60 * 1000) {
      throw new BadRequestException('Observed date cannot be in the future.');
    }
    const maxAgeDays = channelKind === 'online' ? businessRules.staleDays.online : businessRules.staleDays.inStore;
    if (Date.now() - observedAt.getTime() > maxAgeDays * DAY_MS) {
      throw new BadRequestException(`Prices older than ${maxAgeDays} days are too stale for this channel.`);
    }
  }

  /**
   * Duplicate = the same user already reported the same product variant at the same store
   * within 24 hours of this observation (rejected submissions don't count).
   */
  private async assertNotDuplicate(userId: number, listingId: number, observedAt: Date): Promise<void> {
    const windowMs = businessRules.duplicateWindowHours * HOUR_MS;
    const existing = await this.submissions.findOne({
      where: {
        userId,
        listingId,
        status: Not(SubmissionStatus.Rejected),
        observedAt: Between(new Date(observedAt.getTime() - windowMs + 1), new Date(observedAt.getTime() + windowMs - 1)),
      },
    });
    if (existing) {
      throw new ConflictException(
        `Duplicate: you already submitted a price for this product at this store within ${businessRules.duplicateWindowHours} hours (submission #${existing.id}).`,
      );
    }
  }

  /** Median of verified prices for this variant (all stores) in the last 30 days, or null if none. */
  private async verifiedMedian(variantId: number): Promise<number | null> {
    const since = new Date(Date.now() - businessRules.medianWindowDays * DAY_MS);
    const rows = await this.dataSource
      .getRepository(PriceObservation)
      .createQueryBuilder('obs')
      .innerJoin('obs.listing', 'listing')
      .select('obs.price', 'price')
      .where('listing.variantId = :variantId', { variantId })
      .andWhere('obs.verified = :verified', { verified: true })
      .andWhere('obs.observedAt >= :since', { since })
      .getRawMany<{ price: string | number }>();
    return median(rows.map((row) => Number(row.price)));
  }

  private async findOrCreateListing(variantId: number, storeId: number): Promise<Listing> {
    const existing = await this.listings.findOneBy({ variantId, storeId });
    return existing ?? this.listings.save(this.listings.create({ variantId, storeId }));
  }
}
