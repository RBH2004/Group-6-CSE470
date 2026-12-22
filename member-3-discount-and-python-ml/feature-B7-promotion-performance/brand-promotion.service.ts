import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, Repository } from 'typeorm';
import type { BrandContext } from '../brand-access/brand-context.js';
import { mean, round1 } from '../common/benchmark-rules.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { DiscountCheckService } from '../common/discount-check.service.js';
import { inWindow, percentChange, promotionWindows, type Window } from '../common/promotion-performance.js';
import { businessRules } from '../common/rules.config.js';
import { Listing } from '../entities/catalog.entities.js';
import { Concern, Review } from '../entities/engagement.entities.js';
import { DemandEvent } from '../entities/intelligence.entities.js';
import { PriceObservation } from '../entities/price-observation.entity.js';
import { Promotion } from '../entities/promotion.entity.js';
import type { BrandPromotionDto, SaveBrandPromotionDto } from './dto/brand-promotion.dto.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * B7 – promotion performance & honesty pre-check.
 *  - Pre-check: the SAME rule as the customer's fake-discount checker (C3, DiscountCheckService):
 *    the "was" price is compared with the highest verified price of the 30 days before the start.
 *    An Inflated verdict blocks the save until the brand explicitly acknowledges the warning.
 *  - Report: price, demand signals and sentiment in the before / during / after windows
 *    (each as long as the promotion) and the % change of each metric against "before".
 */
@Injectable()
export class BrandPromotionService {
  constructor(
    @InjectRepository(Promotion) private readonly promotions: Repository<Promotion>,
    @InjectRepository(Listing) private readonly listings: Repository<Listing>,
    @InjectRepository(PriceObservation) private readonly observations: Repository<PriceObservation>,
    @InjectRepository(DemandEvent) private readonly events: Repository<DemandEvent>,
    @InjectRepository(Review) private readonly reviews: Repository<Review>,
    @InjectRepository(Concern) private readonly concerns: Repository<Concern>,
    private readonly catalog: CatalogService,
    private readonly rule: DiscountCheckService,
  ) {}

  /** The brand's listings, for the "which pack at which store" picker. */
  async listingOptions(ctx: BrandContext) {
    const rows = await this.listings.find({ where: { variant: { product: { brandId: ctx.brandId } } }, relations: { variant: { product: true }, store: true } });
    return rows
      .map((l) => ({ listingId: l.id, label: `${l.variant.product.name} · ${l.variant.label} · ${l.store.name}`, currentPrice: l.currentPrice }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }

  async list(ctx: BrandContext, now: Date = new Date()) {
    const rows = await this.promotions.find({
      where: { listing: { variant: { product: { brandId: ctx.brandId } } } },
      relations: { listing: { store: true, variant: { product: true } } },
      order: { startsAt: 'DESC' },
    });
    return rows.map((p) => ({
      id: p.id,
      title: p.title,
      productName: p.listing.variant.product.name,
      variant: p.listing.variant.label,
      store: p.listing.store.name,
      claimedOriginalPrice: p.claimedOriginalPrice,
      promoPrice: p.promoPrice,
      startsAt: p.startsAt,
      endsAt: p.endsAt,
      status: now < p.startsAt ? 'Upcoming' : now > p.endsAt ? 'Ended' : 'Running',
      precheckVerdict: p.precheckVerdict,
      warningAcknowledged: p.warningAcknowledged,
      loggedByBrand: p.brandId === ctx.brandId,
    }));
  }

  /** Runs the C3 rule on a planned promotion. Nothing is saved. */
  async precheck(ctx: BrandContext, dto: BrandPromotionDto) {
    const { listing, startsAt, endsAt } = await this.validate(ctx, dto);
    const from = new Date(startsAt.getTime() - businessRules.inflationWindowDays * DAY_MS);
    const history = await this.catalog.getVerifiedHistoryBetween(listing.variantId, from, startsAt);
    const result = this.rule.evaluate(dto.claimedOriginalPrice, dto.promoPrice, history, startsAt);
    return { ...result, startsAt, endsAt, warning: result.verdict === 'Inflated', product: listing.variant.product.name, variant: listing.variant.label, store: listing.store.name };
  }

  async save(ctx: BrandContext, dto: SaveBrandPromotionDto) {
    const check = await this.precheck(ctx, dto);
    if (check.verdict === 'Inflated' && !dto.acknowledgeWarning) {
      throw new ConflictException({
        statusCode: 409,
        message: `Honesty pre-check: this discount would be labelled Inflated. ${check.message} Lower the "was" price, or confirm to save anyway.`,
        precheck: check,
        requiresAcknowledgement: true,
      });
    }
    const saved = await this.promotions.save(
      this.promotions.create({
        listingId: dto.listingId,
        title: dto.title.trim(),
        claimedOriginalPrice: dto.claimedOriginalPrice,
        promoPrice: dto.promoPrice,
        startsAt: check.startsAt,
        endsAt: check.endsAt,
        brandId: ctx.brandId,
        createdById: ctx.userId,
        precheckVerdict: check.verdict,
        warningAcknowledged: check.verdict === 'Inflated',
      }),
    );
    return { success: true, id: saved.id, verdict: check.verdict };
  }

  /** Before / during / after report for one of the brand's promotions. */
  async report(ctx: BrandContext, id: number, now: Date = new Date()) {
    const promotion = await this.promotions.findOne({ where: { id }, relations: { listing: { store: true, variant: { product: true } } } });
    if (!promotion || promotion.listing.variant.product.brandId !== ctx.brandId) throw new NotFoundException('Promotion not found.');
    const productId = promotion.listing.variant.productId;
    const variantId = promotion.listing.variantId;
    const w = promotionWindows(promotion.startsAt, promotion.endsAt);

    const [obs, events, reviews, concerns] = await Promise.all([
      this.observations.find({ where: { verified: true, observedAt: Between(w.before.from, w.after.to), listing: { variantId } } }),
      this.events.find({ where: { productId, type: In(['product_view', 'watchlist_add', 'alert_trigger', 'search']), createdAt: Between(w.before.from, w.after.to) } }),
      this.reviews.find({ where: { productId, hidden: false, createdAt: Between(w.before.from, w.after.to) } }),
      this.concerns.find({ where: { productId, createdAt: Between(w.before.from, w.after.to) } }),
    ]);

    const metrics = (win: Window, inclusive: boolean) => {
      const prices = obs.filter((o) => inWindow(o.observedAt, win, inclusive)).map((o) => o.price);
      const demand = events.filter((e) => inWindow(e.createdAt, win, inclusive));
      const revs = reviews.filter((r) => inWindow(r.createdAt, win, inclusive));
      const days = Math.max(1, (win.to.getTime() - win.from.getTime()) / DAY_MS);
      const avgPrice = mean(prices);
      return {
        averagePrice: avgPrice === null ? null : Math.round(avgPrice),
        priceObservations: prices.length,
        productViews: demand.filter((e) => e.type === 'product_view').length,
        watchlistAdds: demand.filter((e) => e.type === 'watchlist_add').length,
        demandPerDay: round1(demand.length / days),
        reviews: revs.length,
        positiveShare: revs.length ? round1((revs.filter((r) => r.sentiment === 'positive').length / revs.length) * 100) : null,
        averageRating: revs.length ? round1(mean(revs.map((r) => r.rating))!) : null,
        concerns: concerns.filter((c) => inWindow(c.createdAt, win, inclusive)).length,
      };
    };
    const before = metrics(w.before, false);
    const during = metrics(w.during, true);
    const after = metrics(w.after, false);
    const keys = ['averagePrice', 'productViews', 'watchlistAdds', 'demandPerDay', 'reviews', 'positiveShare', 'averageRating', 'concerns'] as const;
    const change = (x: typeof before) => Object.fromEntries(keys.map((k) => [k, percentChange(before[k], x[k])]));

    return {
      promotion: {
        id: promotion.id,
        title: promotion.title,
        productName: promotion.listing.variant.product.name,
        variant: promotion.listing.variant.label,
        store: promotion.listing.store.name,
        claimedOriginalPrice: promotion.claimedOriginalPrice,
        promoPrice: promotion.promoPrice,
        precheckVerdict: promotion.precheckVerdict,
      },
      windows: {
        lengthDays: w.lengthDays,
        before: { from: w.before.from, to: w.before.to },
        during: { from: w.during.from, to: w.during.to },
        after: { from: w.after.from, to: w.after.to },
      },
      afterComplete: now >= w.after.to,
      metrics: { before, during, after },
      change: { during: change(during), after: change(after) },
    };
  }

  private async validate(ctx: BrandContext, dto: BrandPromotionDto) {
    if (dto.promoPrice >= dto.claimedOriginalPrice) throw new BadRequestException('The sale price must be lower than the "was" price.');
    const startsAt = dto.startsAt ? new Date(dto.startsAt) : new Date();
    const endsAt = new Date(dto.endsAt);
    if (endsAt <= startsAt) throw new BadRequestException('The promotion must end after it starts.');
    const listing = await this.listings.findOne({ where: { id: dto.listingId }, relations: { variant: { product: true }, store: true } });
    if (!listing || listing.variant.product.brandId !== ctx.brandId) throw new NotFoundException('Listing not found among your products.');
    return { listing, startsAt, endsAt };
  }
}
