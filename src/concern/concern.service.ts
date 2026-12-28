import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThanOrEqual, Repository } from 'typeorm';
import type { SessionUser } from '../auth/session-user.js';
import { canTransition, maskedCustomerLabel, shouldEscalate, stripPii, type ConcernState } from '../common/engagement-rules.js';
import { businessRules } from '../common/rules.config.js';
import { Product } from '../entities/catalog.entities.js';
import { Concern, ConcernMessage, ConcernStatus } from '../entities/engagement.entities.js';
import { User, UserRole } from '../entities/user.entity.js';
import { NotificationService } from '../notification/notification.service.js';
import { SentimentClient } from '../review/sentiment.client.js';
import type { ConcernReplyDto, CreateConcernDto, RateConcernDto } from './dto/concern.dto.js';

const DAY_MS = 24 * 60 * 60 * 1000;

type Side = 'customer' | 'brand' | 'moderator';

/**
 * C7 – customer ↔ brand concern threads (SRS R7).
 *  - States: Open -> Responded -> Resolved, or Open -> Escalated after 5 days with no brand reply.
 *  - Brands only see concerns about their own brand's products, and never the customer's identity.
 *  - The customer can rate the brand's handling (1–5) once the brand has replied.
 */
@Injectable()
export class ConcernService {
  private readonly logger = new Logger(ConcernService.name);

  constructor(
    @InjectRepository(Concern) private readonly concerns: Repository<Concern>,
    @InjectRepository(ConcernMessage) private readonly messages: Repository<ConcernMessage>,
    @InjectRepository(Product) private readonly products: Repository<Product>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly notifications: NotificationService,
    private readonly ml: SentimentClient,
  ) {}

  async create(user: SessionUser, dto: CreateConcernDto) {
    if (!(await this.products.existsBy({ id: dto.productId }))) throw new NotFoundException('Product not found.');
    const [label] = await this.ml.classify([dto.message.trim()]); // B8: sentiment label for brand insights
    const concern = await this.concerns.save(
      this.concerns.create({ userId: user.id, productId: dto.productId, type: dto.type, message: dto.message.trim(), sentiment: label.label, sentimentSource: label.source }),
    );
    await this.messages.save(this.messages.create({ concernId: concern.id, authorId: user.id, authorLabel: 'Customer', body: concern.message }));
    return { success: true, concern: { id: concern.id, status: concern.status } };
  }

  /** Customers: their own. Brand admins: their brand's products. Moderators/admins: all. */
  async list(user: SessionUser, status?: ConcernStatus) {
    const side = this.sideOf(user);
    const qb = this.concerns
      .createQueryBuilder('concern')
      .innerJoinAndSelect('concern.product', 'product')
      .innerJoinAndSelect('product.brand', 'brand')
      .leftJoinAndSelect('concern.user', 'user')
      .orderBy('concern.createdAt', 'DESC');
    if (side === 'customer') qb.andWhere('concern.userId = :userId', { userId: user.id });
    if (side === 'brand') qb.andWhere('product.brandId = :brandId', { brandId: await this.brandIdOf(user) });
    if (status) qb.andWhere('concern.status = :status', { status });
    const rows = await qb.getMany();
    return rows.map((concern) => this.toView(concern, side));
  }

  async thread(user: SessionUser, id: number) {
    const concern = await this.loadAccessible(user, id);
    const side = this.sideOf(user);
    const messages = await this.messages.find({ where: { concernId: id }, order: { createdAt: 'ASC' } });
    return {
      concern: this.toView(concern, side),
      messages: messages.map((m) => ({
        id: m.id,
        author: m.authorLabel === 'Customer' && side !== 'customer' ? maskedCustomerLabel(concern.id) : m.authorLabel,
        body: side === 'brand' && m.authorLabel === 'Customer' ? stripPii(m.body) : m.body,
        time: m.createdAt,
      })),
    };
  }

  /** Adds a message. A brand's first reply moves Open/Escalated -> Responded. */
  async reply(user: SessionUser, id: number, dto: ConcernReplyDto) {
    const concern = await this.loadAccessible(user, id);
    if (concern.status === ConcernStatus.Resolved) throw new BadRequestException('This concern is resolved and closed.');
    const side = this.sideOf(user);
    if (user.role === UserRole.BrandAnalyst) throw new ForbiddenException('Brand Analysts have read-only access. Ask your Brand Admin to reply.');
    const label = side === 'brand' ? 'Brand Representative' : side === 'moderator' ? 'BrandTruth Moderator' : 'Customer';
    await this.messages.save(this.messages.create({ concernId: id, authorId: user.id, authorLabel: label, body: dto.body.trim() }));

    if (side !== 'customer' && canTransition(concern.status as ConcernState, 'Responded', side)) {
      concern.status = ConcernStatus.Responded;
    }
    if (side === 'brand' && !concern.firstBrandReplyAt) concern.firstBrandReplyAt = new Date();
    await this.concerns.save(concern);

    if (side !== 'customer') {
      await this.notifications.notify(concern.userId, 'concern', `Reply on your concern #${concern.id}`, `${label}: ${dto.body.trim().slice(0, 300)}`);
    }
    return { success: true, status: concern.status };
  }

  /** Customer (own concern) or moderator closes the thread. */
  async resolve(user: SessionUser, id: number) {
    const concern = await this.loadAccessible(user, id);
    const side = this.sideOf(user);
    if (!canTransition(concern.status as ConcernState, 'Resolved', side)) {
      throw new ForbiddenException(side === 'brand' ? 'Only the customer or a moderator can resolve a concern.' : `A ${concern.status} concern cannot be resolved.`);
    }
    concern.status = ConcernStatus.Resolved;
    concern.resolvedAt = new Date();
    await this.concerns.save(concern);
    return { success: true, status: concern.status };
  }

  /** Customer rates the brand's handling, 1–5, after the brand has replied. */
  async rate(user: SessionUser, id: number, dto: RateConcernDto) {
    const concern = await this.concerns.findOneBy({ id });
    if (!concern || concern.userId !== user.id) throw new NotFoundException('Concern not found.');
    if (!concern.firstBrandReplyAt) throw new BadRequestException('You can rate the brand once it has replied.');
    concern.replyRating = dto.rating;
    await this.concerns.save(concern);
    return { success: true, replyRating: concern.replyRating };
  }

  /** Every hour: Open concerns with no brand reply for 5+ days become Escalated. */
  @Cron(CronExpression.EVERY_HOUR, { name: 'concern-escalation' })
  async scheduledEscalation() {
    const result = await this.escalateOverdue();
    if (result.escalated) this.logger.log(`Escalated ${result.escalated} concern(s).`);
  }

  async escalateOverdue(now: Date = new Date()) {
    const cutoff = new Date(now.getTime() - businessRules.escalationDays * DAY_MS);
    const candidates = await this.concerns.find({ where: { status: ConcernStatus.Open, createdAt: LessThanOrEqual(cutoff) } });
    const overdue = candidates.filter((c) => shouldEscalate({ status: c.status as ConcernState, createdAt: c.createdAt }, now));
    for (const concern of overdue) {
      concern.status = ConcernStatus.Escalated;
      concern.escalatedAt = now;
      await this.concerns.save(concern);
      await this.messages.save(
        this.messages.create({ concernId: concern.id, authorId: null, authorLabel: 'BrandTruth Moderator', body: `No brand reply within ${businessRules.escalationDays} days. Escalated to the moderation team.` }),
      );
      await this.notifications.notify(concern.userId, 'concern', `Concern #${concern.id} escalated`, 'The brand did not reply in time, so a BrandTruth moderator will follow up.');
    }
    return { escalated: overdue.length, at: now.toISOString() };
  }

  // ---------- helpers ----------

  private sideOf(user: SessionUser): Side {
    if (user.role === UserRole.BrandAdmin || user.role === UserRole.BrandAnalyst) return 'brand';
    if (user.role === UserRole.Moderator || user.role === UserRole.Admin) return 'moderator';
    return 'customer';
  }

  /** Read from the database (not the session) so a changed brand link applies at once. */
  private async brandIdOf(user: SessionUser): Promise<number> {
    const fresh = await this.users.findOneBy({ id: user.id });
    if (!fresh?.brandId) throw new ForbiddenException('This brand account is not linked to a brand yet.');
    return fresh.brandId;
  }

  /** 404 for concerns the user may not see, so brands cannot probe other brands' ids. */
  private async loadAccessible(user: SessionUser, id: number): Promise<Concern> {
    const concern = await this.concerns.findOne({ where: { id }, relations: { product: { brand: true }, user: true } });
    if (!concern) throw new NotFoundException('Concern not found.');
    const side = this.sideOf(user);
    if (side === 'customer' && concern.userId !== user.id) throw new NotFoundException('Concern not found.');
    if (side === 'brand' && concern.product.brandId !== (await this.brandIdOf(user))) throw new NotFoundException('Concern not found.');
    return concern;
  }

  private toView(concern: Concern, side: Side) {
    const overdueAt = new Date(concern.createdAt.getTime() + businessRules.escalationDays * DAY_MS);
    return {
      id: concern.id,
      customerLabel: side === 'customer' ? 'You' : maskedCustomerLabel(concern.id),
      // Only moderators may see who the customer really is.
      customerName: side === 'moderator' ? concern.user?.name ?? null : undefined,
      productId: concern.productId,
      productName: concern.product?.name,
      brand: concern.product?.brand?.name,
      type: concern.type,
      message: side === 'brand' ? stripPii(concern.message) : concern.message,
      status: concern.status,
      replyRating: concern.replyRating,
      createdAt: concern.createdAt,
      escalatedAt: concern.escalatedAt,
      escalatesAt: concern.status === ConcernStatus.Open ? overdueAt : null,
    };
  }
}
