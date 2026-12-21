import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThanOrEqual, Repository } from 'typeorm';
import type { BrandContext } from '../brand-access/brand-context.js';
import { PlanService } from '../brand-access/plan.service.js';
import { mean, priceIndex, round1, suggestEquivalents, weeklyIndexSeries, type DatedPrice } from '../common/benchmark-rules.js';
import { PriceNormalizationService } from '../common/price-normalization.service.js';
import { Product } from '../entities/catalog.entities.js';
import { CompetitorTrack } from '../entities/intelligence.entities.js';
import { PriceObservation } from '../entities/price-observation.entity.js';
import type { TrackCompetitorDto } from './dto/benchmark.dto.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const productRelations = { brand: true, category: true, variants: { unit: true, listings: { store: { channel: true } } } } as const;

/**
 * B3 – competitor price benchmarking.
 * Prices are compared PER UNIT (per kg / litre / piece, PriceNormalizationService), using
 * each listing's latest VERIFIED price, so different pack sizes compare fairly.
 *   price index = own price / average competitor price × 100   (per channel and overall)
 * The number of tracked competitors is capped by the brand's plan (B10).
 */
@Injectable()
export class BenchmarkService {
  constructor(
    @InjectRepository(CompetitorTrack) private readonly tracks: Repository<CompetitorTrack>,
    @InjectRepository(Product) private readonly products: Repository<Product>,
    @InjectRepository(PriceObservation) private readonly observations: Repository<PriceObservation>,
    private readonly normalization: PriceNormalizationService,
    private readonly plans: PlanService,
  ) {}

  /** Own products with their tracked competitors and current overall index. */
  async overview(ctx: BrandContext) {
    const [own, tracks, plan] = await Promise.all([
      this.products.find({ where: { brandId: ctx.brandId }, relations: productRelations, order: { name: 'ASC' } }),
      this.tracks.find({ where: { brandId: ctx.brandId }, relations: { competitorProduct: productRelations } }),
      this.plans.planOf(ctx.brandId),
    ]);
    return {
      usage: { tracked: tracks.length, limit: plan.maxCompetitors, plan: plan.name },
      products: own.map((p) => {
        const mine = tracks.filter((t) => t.ownProductId === p.id);
        const ownPrice = this.currentPerUnit(p).overall;
        return {
          id: p.id,
          name: p.name,
          category: p.category.name,
          ownPrice,
          index: priceIndex(ownPrice, mine.map((t) => this.currentPerUnit(t.competitorProduct).overall).filter((x): x is number => x !== null)),
          competitors: mine.map((t) => ({ trackId: t.id, productId: t.competitorProductId, name: t.competitorProduct.name, brand: t.competitorProduct.brand.name, source: t.source })),
        };
      }),
    };
  }

  async suggestions(ctx: BrandContext, ownProductId: number) {
    const own = await this.ownProduct(ctx, ownProductId);
    const candidates = await this.products.find({ where: { categoryId: own.categoryId }, relations: productRelations });
    const tracked = new Set((await this.tracks.findBy({ brandId: ctx.brandId, ownProductId })).map((t) => t.competitorProductId));
    const ownPrice = this.currentPerUnit(own).overall;
    const suggestions = suggestEquivalents(
      { productId: own.id, brandId: own.brandId, categoryId: own.categoryId, price: ownPrice },
      candidates.filter((c) => !tracked.has(c.id)).map((c) => ({ productId: c.id, name: c.name, brand: c.brand.name, brandId: c.brandId, categoryId: c.categoryId, price: this.currentPerUnit(c).overall })),
    );
    // Everything else in the category, for a manual pick.
    const others = candidates
      .filter((c) => c.brandId !== ctx.brandId && !tracked.has(c.id))
      .map((c) => ({ productId: c.id, name: c.name, brand: c.brand.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return { ownPrice, unitLabel: this.currentPerUnit(own).unitLabel, suggestions, others };
  }

  async track(ctx: BrandContext, dto: TrackCompetitorDto) {
    await this.ownProduct(ctx, dto.ownProductId);
    const competitor = await this.products.findOneBy({ id: dto.competitorProductId });
    if (!competitor) throw new NotFoundException('Competitor product not found.');
    if (competitor.brandId === ctx.brandId) throw new BadRequestException('Pick a product from another brand.');
    if (await this.tracks.existsBy({ brandId: ctx.brandId, ownProductId: dto.ownProductId, competitorProductId: dto.competitorProductId })) {
      throw new ConflictException('This competitor is already tracked for that product.');
    }
    await this.plans.assertCompetitorSlot(ctx.brandId, await this.tracks.countBy({ brandId: ctx.brandId }));
    const saved = await this.tracks.save(this.tracks.create({ brandId: ctx.brandId, ownProductId: dto.ownProductId, competitorProductId: dto.competitorProductId, source: dto.source ?? 'manual' }));
    return { success: true, trackId: saved.id };
  }

  async untrack(ctx: BrandContext, trackId: number) {
    const result = await this.tracks.delete({ id: trackId, brandId: ctx.brandId });
    if (!result.affected) throw new NotFoundException('Tracked competitor not found.');
    return { success: true };
  }

  /** Price position per channel today, each competitor's gap, and the weekly index over the period. */
  async benchmark(ctx: BrandContext, ownProductId: number, days = 90, now: Date = new Date()) {
    const own = await this.ownProduct(ctx, ownProductId);
    const tracks = await this.tracks.find({ where: { brandId: ctx.brandId, ownProductId }, relations: { competitorProduct: productRelations } });
    const competitors = tracks.map((t) => t.competitorProduct);
    const ownNow = this.currentPerUnit(own);
    const compNow = competitors.map((c) => ({ product: c, prices: this.currentPerUnit(c) }));

    const channels = [...new Set([...Object.keys(ownNow.byChannel), ...compNow.flatMap((c) => Object.keys(c.prices.byChannel))])].sort();
    const perChannel = channels.map((channel) => {
      const ownPrice = ownNow.byChannel[channel] ?? null;
      const compPrices = compNow.map((c) => c.prices.byChannel[channel]).filter((x): x is number => x !== undefined);
      const compAvg = mean(compPrices);
      return { channel, own: ownPrice, competitorAverage: compAvg === null ? null : round1(compAvg), competitorsPriced: compPrices.length, index: priceIndex(ownPrice, compPrices) };
    });

    const from = new Date(now.getTime() - days * DAY_MS);
    const [ownHistory, compHistory] = await Promise.all([this.perUnitHistory([own], from), this.perUnitHistory(competitors, from)]);

    return {
      product: { id: own.id, name: own.name, category: own.category.name, unitLabel: ownNow.unitLabel },
      days,
      overall: { own: ownNow.overall, competitorAverage: mean(compNow.map((c) => c.prices.overall).filter((x): x is number => x !== null)), index: priceIndex(ownNow.overall, compNow.map((c) => c.prices.overall).filter((x): x is number => x !== null)) },
      perChannel,
      competitors: compNow.map(({ product, prices }) => ({
        productId: product.id,
        name: product.name,
        brand: product.brand.name,
        price: prices.overall,
        gapPercent: ownNow.overall !== null && prices.overall !== null ? round1(((ownNow.overall - prices.overall) / prices.overall) * 100) : null,
      })),
      series: weeklyIndexSeries(ownHistory, compHistory, from, now),
    };
  }

  // ---------- helpers ----------

  private async ownProduct(ctx: BrandContext, id: number) {
    const product = await this.products.findOne({ where: { id }, relations: productRelations });
    if (!product || product.brandId !== ctx.brandId) throw new NotFoundException('Product not found in your catalog.');
    return product;
  }

  /**
   * Which variants are comparable: for products sold by weight or volume every pack size
   * (compared per kg / litre); for products sold per piece only the base model (the first
   * variant), so a 4GB phone is not averaged with its 8GB version.
   */
  private comparableVariants(product: Product) {
    const variants = [...(product.variants ?? [])].sort((a, b) => a.id - b.id);
    return variants[0]?.unit?.code === 'pcs' ? variants.slice(0, 1) : variants;
  }

  /** Average per-unit price of the product's verified current listings, overall and per channel. */
  private currentPerUnit(product: Product) {
    const byChannelLists: Record<string, number[]> = {};
    let unitLabel: string | null = null;
    for (const variant of this.comparableVariants(product)) {
      for (const listing of variant.listings ?? []) {
        if (!listing.lastVerified || listing.currentPrice === null) continue;
        const unit = this.normalization.perUnitPrice(listing.currentPrice, variant.quantity, variant.unit?.code ?? 'pcs');
        if (!unit) continue;
        unitLabel = unit.perUnitLabel;
        (byChannelLists[listing.store.channel.name] ??= []).push(unit.perUnit);
      }
    }
    const byChannel: Record<string, number> = {};
    for (const [channel, values] of Object.entries(byChannelLists)) byChannel[channel] = round1(mean(values)!);
    const all = Object.values(byChannelLists).flat();
    return { overall: all.length ? round1(mean(all)!) : null, byChannel, unitLabel };
  }

  private async perUnitHistory(products: Product[], from: Date): Promise<DatedPrice[]> {
    const variantIds = products.flatMap((p) => this.comparableVariants(p).map((v) => v.id));
    if (variantIds.length === 0) return [];
    const rows = await this.observations.find({
      where: { verified: true, observedAt: MoreThanOrEqual(from), listing: { variantId: In(variantIds) } },
      relations: { listing: { variant: { unit: true } } },
    });
    return rows
      .map((o) => ({ date: o.observedAt, unit: this.normalization.perUnitPrice(o.price, o.listing.variant.quantity, o.listing.variant.unit.code) }))
      .filter((r): r is { date: Date; unit: { perUnit: number; perUnitLabel: string } } => r.unit !== null)
      .map((r) => ({ date: r.date, price: r.unit.perUnit }));
  }
}
