import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThanOrEqual, Repository } from 'typeorm';
import type { BrandContext } from '../brand-access/brand-context.js';
import { mean, round1 } from '../common/benchmark-rules.js';
import { describeElasticity, fitLogLog, predictQuantity, type DemandPoint } from '../common/elasticity.js';
import { percentChange } from '../common/promotion-performance.js';
import { Product } from '../entities/catalog.entities.js';
import { DemandEvent, OrderRecord } from '../entities/intelligence.entities.js';
import { PriceObservation } from '../entities/price-observation.entity.js';
import type { SimulateDto } from './dto/simulator.dto.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKS = 26;

/**
 * B9 – what-if pricing simulator.
 * Builds weekly (price, demand) points for a product, fits ln(demand) = a + b·ln(price)
 * (log-log regression; b = price elasticity) and predicts demand and revenue at a new price.
 *   signals: price = weekly average verified price of the first variant,
 *            demand = product views + watchlist adds that week (B5 demand signals)
 *   sales:   price = average unit price, demand = units, from the brand's uploaded orders (B6)
 * Fewer than 10 points gives a warning.
 */
@Injectable()
export class PricingSimulatorService {
  constructor(
    @InjectRepository(Product) private readonly products: Repository<Product>,
    @InjectRepository(PriceObservation) private readonly observations: Repository<PriceObservation>,
    @InjectRepository(DemandEvent) private readonly events: Repository<DemandEvent>,
    @InjectRepository(OrderRecord) private readonly orders: Repository<OrderRecord>,
  ) {}

  async productOptions(ctx: BrandContext) {
    const products = await this.products.find({ where: { brandId: ctx.brandId }, relations: { variants: { listings: true } }, order: { name: 'ASC' } });
    const withSales = new Set((await this.orders.find({ where: { brandId: ctx.brandId }, select: { productId: true } })).map((o) => o.productId));
    return products.map((p) => {
      const variant = [...p.variants].sort((a, b) => a.id - b.id)[0];
      const prices = (variant?.listings ?? []).filter((l) => l.lastVerified && l.currentPrice !== null).map((l) => l.currentPrice!);
      return { id: p.id, name: p.name, variant: variant?.label ?? null, currentPrice: prices.length ? Math.round(mean(prices)!) : null, hasSales: withSales.has(p.id) };
    });
  }

  async dataset(ctx: BrandContext, productId: number, source: 'signals' | 'sales', now: Date = new Date()) {
    const product = await this.products.findOne({ where: { id: productId }, relations: { variants: true } });
    if (!product || product.brandId !== ctx.brandId) throw new NotFoundException('Product not found in your catalog.');
    const from = new Date(now.getTime() - WEEKS * 7 * DAY_MS);
    const weekOf = (d: Date) => Math.floor((d.getTime() - from.getTime()) / (7 * DAY_MS));
    const weeks = Array.from({ length: WEEKS }, (_, i) => ({ weekStart: new Date(from.getTime() + i * 7 * DAY_MS).toISOString().slice(0, 10), prices: [] as number[], quantity: 0 }));

    if (source === 'sales') {
      const rows = await this.orders.find({ where: { brandId: ctx.brandId, productId, orderDate: MoreThanOrEqual(from) } });
      for (const r of rows) {
        const w = weeks[weekOf(r.orderDate)];
        if (!w) continue;
        w.prices.push(r.amount / r.quantity);
        w.quantity += r.quantity;
      }
    } else {
      const variant = [...product.variants].sort((a, b) => a.id - b.id)[0];
      if (!variant) throw new BadRequestException('This product has no variants.');
      const [obs, events] = await Promise.all([
        this.observations.find({ where: { verified: true, observedAt: MoreThanOrEqual(from), listing: { variantId: variant.id } } }),
        this.events.find({ where: { productId, type: In(['product_view', 'watchlist_add']), createdAt: MoreThanOrEqual(from) } }),
      ]);
      obs.forEach((o) => weeks[weekOf(o.observedAt)]?.prices.push(o.price));
      events.forEach((e) => {
        const w = weeks[weekOf(e.createdAt)];
        if (w) w.quantity += 1;
      });
    }

    const points = weeks
      .filter((w) => w.prices.length > 0 && w.quantity > 0)
      .map((w) => ({ weekStart: w.weekStart, price: Math.round(mean(w.prices)!), quantity: w.quantity }));
    return { product: { id: product.id, name: product.name }, source, points };
  }

  async simulate(ctx: BrandContext, dto: SimulateDto) {
    const source = dto.source ?? 'signals';
    const data = await this.dataset(ctx, dto.productId, source);
    const model = fitLogLog(data.points as DemandPoint[]);
    if (!model) {
      throw new BadRequestException(
        data.points.length < 3
          ? `Only ${data.points.length} week(s) with both a price and demand; at least 3 are needed to estimate elasticity.${source === 'sales' ? ' Upload order history for this product first (Gateway products).' : ''}`
          : 'The price did not change in this data, so elasticity cannot be estimated.',
      );
    }
    const recent = data.points.slice(-4);
    const currentPrice = Math.round(mean(recent.map((p) => p.price))!);
    const currentDemand = predictQuantity(model, currentPrice);
    const newDemand = predictQuantity(model, dto.newPrice);
    const lo = Math.min(currentPrice, dto.newPrice) * 0.8;
    const hi = Math.max(currentPrice, dto.newPrice) * 1.2;
    const curve = Array.from({ length: 13 }, (_, i) => {
      const price = Math.round(lo + ((hi - lo) * i) / 12);
      const demand = predictQuantity(model, price);
      return { price, demand: round1(demand), revenue: Math.round(price * demand) };
    });

    return {
      ...data,
      model: { ...model, interpretation: describeElasticity(model.elasticity) },
      current: { price: currentPrice, demand: round1(currentDemand), revenue: Math.round(currentPrice * currentDemand) },
      scenario: {
        price: dto.newPrice,
        demand: round1(newDemand),
        revenue: Math.round(dto.newPrice * newDemand),
        priceChangePercent: percentChange(currentPrice, dto.newPrice),
        demandChangePercent: percentChange(currentDemand, newDemand),
        revenueChangePercent: percentChange(currentPrice * currentDemand, dto.newPrice * newDemand),
      },
      curve,
      unit: source === 'sales' ? 'units per week' : 'demand signals per week',
    };
  }
}
