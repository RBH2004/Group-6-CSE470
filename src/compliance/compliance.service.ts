import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import type { BrandContext } from '../brand-access/brand-context.js';
import { canMoveViolation, checkMapRule, validateMapRule, violationGapPercent, type ViolationState } from '../common/map-rules.js';
import { Listing, ProductVariant } from '../entities/catalog.entities.js';
import { MapRule, MapViolation, ViolationStatus } from '../entities/intelligence.entities.js';
import { User, UserRole } from '../entities/user.entity.js';
import { NotificationService } from '../notification/notification.service.js';
import type { UpdateViolationDto, UpsertMapRuleDto, ViolationQueryDto } from './dto/compliance.dto.js';

const OPEN = [ViolationStatus.New, ViolationStatus.Acknowledged];

/**
 * B4 – cross-channel price compliance (MAP monitoring).
 *  - A brand sets a minimum advertised price (MAP) and/or MSRP per variant.
 *  - The scan (hourly cron, after every price-feed upload, or "Scan now") compares each
 *    listing's latest VERIFIED price with the rule. The brand's own declared prices are skipped.
 *  - One open violation per (rule, listing, kind): a later scan updates it instead of duplicating.
 *  - New violations notify the brand team. States: New -> Acknowledged -> Resolved.
 */
@Injectable()
export class ComplianceService {
  private readonly logger = new Logger(ComplianceService.name);

  constructor(
    @InjectRepository(MapRule) private readonly rules: Repository<MapRule>,
    @InjectRepository(MapViolation) private readonly violations: Repository<MapViolation>,
    @InjectRepository(ProductVariant) private readonly variants: Repository<ProductVariant>,
    @InjectRepository(Listing) private readonly listings: Repository<Listing>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly notifications: NotificationService,
  ) {}

  /** Every variant of the brand with its rule (if any) and its open violation count. */
  async listRules(ctx: BrandContext) {
    const variants = await this.variants.find({ where: { product: { brandId: ctx.brandId } }, relations: { product: true }, order: { productId: 'ASC', id: 'ASC' } });
    const rules = await this.rules.findBy({ brandId: ctx.brandId });
    const open = await this.violations.find({ where: { brandId: ctx.brandId, status: In(OPEN) } });
    return variants.map((v) => {
      const rule = rules.find((r) => r.variantId === v.id) ?? null;
      return {
        variantId: v.id,
        productName: v.product.name,
        variant: v.label,
        sku: v.sku,
        catalogMsrp: v.msrp,
        rule: rule && { id: rule.id, minAdvertisedPrice: rule.minAdvertisedPrice, msrp: rule.msrp, active: rule.active },
        openViolations: rule ? open.filter((o) => o.ruleId === rule.id).length : 0,
      };
    });
  }

  async upsertRule(ctx: BrandContext, variantId: number, dto: UpsertMapRuleDto) {
    const variant = await this.variants.findOne({ where: { id: variantId }, relations: { product: true } });
    if (!variant || variant.product.brandId !== ctx.brandId) throw new NotFoundException('Variant not found in your catalog.');
    const values = { minAdvertisedPrice: dto.minAdvertisedPrice ?? null, msrp: dto.msrp ?? null };
    const error = validateMapRule(values);
    if (error) throw new BadRequestException(error);
    const rule = (await this.rules.findOneBy({ variantId })) ?? this.rules.create({ brandId: ctx.brandId, variantId });
    Object.assign(rule, values, { active: dto.active ?? rule.active ?? true });
    await this.rules.save(rule);
    const scan = await this.scan(ctx.brandId);
    return { success: true, rule, scan };
  }

  async deleteRule(ctx: BrandContext, variantId: number) {
    const result = await this.rules.delete({ brandId: ctx.brandId, variantId });
    if (!result.affected) throw new NotFoundException('No rule for this variant.');
    return { success: true };
  }

  @Cron(CronExpression.EVERY_HOUR, { name: 'map-compliance-scan' })
  async scheduledScan() {
    const result = await this.scan();
    if (result.created) this.logger.log(`MAP scan: ${JSON.stringify(result)}`);
  }

  /** Checks every active rule (of one brand, or of all brands for the cron job). */
  async scan(brandId?: number, now: Date = new Date()) {
    const rules = await this.rules.find({ where: { active: true, ...(brandId ? { brandId } : {}) } });
    let created = 0;
    let updated = 0;
    let cleared = 0;
    const newByBrand = new Map<number, number>();

    for (const rule of rules) {
      const listings = await this.listings.find({ where: { variantId: rule.variantId, lastVerified: true } });
      const open = await this.violations.find({ where: { ruleId: rule.id, status: In(OPEN) } });
      const breakingKeys = new Set<string>();

      for (const listing of listings) {
        if (listing.currentPrice === null || listing.lastSource === 'brand') continue; // the brand's own declared price is not a seller violation
        const kind = checkMapRule(listing.currentPrice, rule);
        if (!kind) continue;
        const key = `${listing.id}:${kind}`;
        breakingKeys.add(key);
        const threshold = kind === 'below_map' ? rule.minAdvertisedPrice! : rule.msrp!;
        const existing = open.find((v) => v.listingId === listing.id && v.kind === kind);
        if (existing) {
          Object.assign(existing, { observedPrice: listing.currentPrice, threshold, lastSeenAt: now, stillBreaking: true });
          await this.violations.save(existing);
          updated += 1;
        } else {
          await this.violations.save(
            this.violations.create({ brandId: rule.brandId, ruleId: rule.id, listingId: listing.id, kind, observedPrice: listing.currentPrice, threshold, firstSeenAt: now, lastSeenAt: now }),
          );
          created += 1;
          newByBrand.set(rule.brandId, (newByBrand.get(rule.brandId) ?? 0) + 1);
        }
      }
      for (const violation of open) {
        if (!breakingKeys.has(`${violation.listingId}:${violation.kind}`) && violation.stillBreaking) {
          violation.stillBreaking = false;
          await this.violations.save(violation);
          cleared += 1;
        }
      }
    }

    for (const [id, count] of newByBrand) await this.notifyTeam(id, count);
    return { rulesChecked: rules.length, created, updated, cleared, at: now.toISOString() };
  }

  async list(ctx: BrandContext, query: ViolationQueryDto) {
    const qb = this.violations
      .createQueryBuilder('v')
      .innerJoinAndSelect('v.rule', 'rule')
      .innerJoinAndSelect('v.listing', 'listing')
      .innerJoinAndSelect('listing.variant', 'variant')
      .innerJoinAndSelect('variant.product', 'product')
      .innerJoinAndSelect('listing.store', 'store')
      .innerJoinAndSelect('store.channel', 'channel')
      .innerJoinAndSelect('store.region', 'region')
      .where('v.brandId = :brandId', { brandId: ctx.brandId })
      .orderBy('v.lastSeenAt', 'DESC');
    if (query.status === 'open') qb.andWhere('v.status IN (:...open)', { open: OPEN });
    else if (query.status) qb.andWhere('v.status = :status', { status: query.status });
    if (query.channel && query.channel !== 'all') qb.andWhere('channel.name = :channel', { channel: query.channel });
    if (query.region && query.region !== 'all') qb.andWhere('region.name = :region', { region: query.region });
    if (query.kind) qb.andWhere('v.kind = :kind', { kind: query.kind });
    const rows = await qb.getMany();

    const all = await this.violations.find({ where: { brandId: ctx.brandId } });
    return {
      counts: {
        New: all.filter((v) => v.status === ViolationStatus.New).length,
        Acknowledged: all.filter((v) => v.status === ViolationStatus.Acknowledged).length,
        Resolved: all.filter((v) => v.status === ViolationStatus.Resolved).length,
      },
      violations: rows.map((v) => ({
        id: v.id,
        productName: v.listing.variant.product.name,
        variant: v.listing.variant.label,
        store: v.listing.store.name,
        channel: v.listing.store.channel.name,
        region: v.listing.store.region.name,
        kind: v.kind,
        observedPrice: v.observedPrice,
        threshold: v.threshold,
        gapPercent: violationGapPercent(v.observedPrice, v.threshold),
        status: v.status,
        stillBreaking: v.stillBreaking,
        firstSeenAt: v.firstSeenAt,
        lastSeenAt: v.lastSeenAt,
        note: v.note,
      })),
    };
  }

  async update(ctx: BrandContext, id: number, dto: UpdateViolationDto) {
    const violation = await this.violations.findOneBy({ id, brandId: ctx.brandId });
    if (!violation) throw new NotFoundException('Violation not found.');
    if (!canMoveViolation(violation.status as ViolationState, dto.status)) throw new BadRequestException(`A ${violation.status} violation cannot move to ${dto.status}.`);
    violation.status = dto.status as ViolationStatus;
    if (dto.status === 'Acknowledged') violation.acknowledgedAt = new Date();
    if (dto.status === 'Resolved') violation.resolvedAt = new Date();
    if (dto.note) violation.note = dto.note.trim();
    await this.violations.save(violation);
    return { success: true, status: violation.status };
  }

  private async notifyTeam(brandId: number, count: number) {
    const team = await this.users.find({ where: { brandId, role: In([UserRole.BrandAdmin, UserRole.BrandAnalyst]) } });
    for (const member of team) {
      await this.notifications.notify(member.id, 'brand', `${count} new MAP violation${count > 1 ? 's' : ''}`, 'A verified seller price broke your minimum advertised price or MSRP. Open Price compliance to review.');
    }
  }
}

