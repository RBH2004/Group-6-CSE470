import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { DemandEventService, type DemandActor } from '../analytics/demand-event.service.js';
import { buyTiming, priceStats } from '../common/price-analytics.js';
import { businessRules } from '../common/rules.config.js';
import { CatalogService } from './catalog.service.js';

/**
 * C2 – price history chart data and the buy-timing badge (SRS R2).
 *  - Chart: VERIFIED prices over the last 30 or 90 days, one series per channel,
 *    with low / high / mean per channel and overall.
 *  - Badge: today's cheapest verified price compared with the 90-day P25 / P75
 *    of the same variant. Fewer than 5 verified points -> "Not enough data".
 * One variant at a time, so a 5 kg bag is never compared with a 1 kg bag.
 */
@Injectable()
export class PriceAnalyticsService {
  constructor(
    private readonly catalog: CatalogService,
    /** B5/B7/B9 demand signals (product views). */
    @Optional() private readonly demand?: DemandEventService,
  ) {}

  async getHistory(slug: string, days: number = businessRules.buyTimingWindowDays, variantId?: number) {
    const product = await this.catalog.findBySlug(slug);
    const variants = [...(product.variants ?? [])].sort((a, b) => a.id - b.id);
    if (variants.length === 0) throw new BadRequestException('This product has no variants.');
    const variant = variantId ? variants.find((v) => v.id === variantId) : variants[0];
    if (!variant) throw new BadRequestException(`Variant ${variantId} does not belong to this product.`);

    const chartPoints = await this.catalog.getPriceHistory(product.id, days, true, variant.id);

    // Stats per channel (SRS: "per channel with low, high, and mean").
    const byChannel = new Map<string, number[]>();
    for (const point of chartPoints) byChannel.set(point.channel, [...(byChannel.get(point.channel) ?? []), point.price]);
    const channels = [...byChannel.entries()].map(([channel, prices]) => ({ channel, ...priceStats(prices)! }));

    return {
      product: { id: product.id, slug: product.slug, name: product.name, brand: product.brand.name },
      variant: { id: variant.id, label: variant.label },
      variants: variants.map((v) => ({ id: v.id, label: v.label })),
      windowDays: days,
      points: chartPoints.map((p) => ({ date: p.date, price: p.price, store: p.store, channel: p.channel })),
      overall: priceStats(chartPoints.map((p) => p.price)),
      channels,
      enoughData: chartPoints.length >= businessRules.minObservationsForStats,
      buyTiming: await this.buyTimingFor(product.id, variant),
    };
  }

  /** Product page = C1 comparison table + C2 buy-timing badge of the first variant. */
  async getProductPage(slug: string, actor?: DemandActor) {
    const product = await this.catalog.findBySlug(slug);
    if (actor) await this.demand?.record('product_view', actor, { productId: product.id, categoryId: product.categoryId });
    const detail = this.catalog.toDetail(product);
    const firstVariant = [...product.variants].sort((a, b) => a.id - b.id)[0];
    return { ...detail, buyTiming: firstVariant ? await this.buyTimingFor(product.id, firstVariant) : null };
  }

  /** Badge for one variant: always uses the 90-day window, whatever the chart shows. */
  async buyTimingFor(productId: number, variant: { id: number; listings?: Array<{ currentPrice: number | null; lastVerified: boolean }> }) {
    const window = businessRules.buyTimingWindowDays;
    const history = await this.catalog.getPriceHistory(productId, window, true, variant.id);
    const currentVerified = (variant.listings ?? []).filter((l) => l.lastVerified && l.currentPrice !== null).map((l) => l.currentPrice as number);
    const current = currentVerified.length ? Math.min(...currentVerified) : null;
    return buyTiming(
      history.map((h) => h.price),
      current,
      window,
    );
  }
}
