import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { dailySeries, forecastFromObservations, type ForecastResult } from '../common/forecast.js';
import { businessRules } from '../common/rules.config.js';
import { Product } from '../entities/catalog.entities.js';
import { PriceForecast } from '../entities/governance.entities.js';
import { PriceObservation } from '../entities/price-observation.entity.js';
import { MlClient } from '../ml/ml.client.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const HISTORY_DAYS = 182;

export const DIRECTION_LABELS = { likely_to_drop: 'Likely to drop', stable: 'Stable', likely_to_rise: 'Likely to rise' } as const;

/**
 * P5 – 14-day price direction per variant.
 * A scheduled job (daily, 02:30) and an admin button refresh every forecast. Each variant
 * with 30+ verified observations is forecast by the Python service (Holt linear smoothing)
 * or, when Python is offline, by the same model in TypeScript. The backtest error (MAPE on
 * the held-out last 14 days) is stored with every forecast and summarised for the admin.
 */
@Injectable()
export class ForecastService {
  private readonly logger = new Logger(ForecastService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Optional() private readonly ml?: MlClient,
    @Optional() private readonly audit?: AuditService,
  ) {}

  @Cron('0 30 2 * * *', { name: 'forecast-refresh' })
  async scheduledRefresh() {
    const result = await this.refreshAll();
    this.logger.log(`Forecasts refreshed: ${result.forecast} variants (${result.engine}).`);
  }

  /** Verified observations of every variant over the last ~6 months, grouped by variant. */
  async observationsByVariant(now = new Date(), variantIds?: number[], days = HISTORY_DAYS): Promise<Map<number, Array<{ date: Date; price: number }>>> {
    const since = new Date(now.getTime() - days * DAY_MS);
    const qb = this.dataSource
      .getRepository(PriceObservation)
      .createQueryBuilder('obs')
      .innerJoin('obs.listing', 'listing')
      .select('listing.variantId', 'variantId')
      .addSelect('obs.price', 'price')
      .addSelect('obs.observedAt', 'observedAt')
      .where('obs.verified = :verified', { verified: true })
      .andWhere('obs.observedAt >= :since', { since });
    if (variantIds?.length) qb.andWhere('listing.variantId IN (:...variantIds)', { variantIds });
    const rows = await qb.getRawMany<{ variantId: number; price: string | number; observedAt: string | Date }>();
    const byVariant = new Map<number, Array<{ date: Date; price: number }>>();
    for (const row of rows) {
      const id = Number(row.variantId);
      const list = byVariant.get(id) ?? [];
      list.push({ date: new Date(row.observedAt), price: Number(row.price) });
      byVariant.set(id, list);
    }
    return byVariant;
  }

  async refreshAll(actor?: { id: number; role: string }) {
    const byVariant = await this.observationsByVariant();
    const eligible = [...byVariant.entries()].filter(([, points]) => points.length >= businessRules.forecastMinObservations);

    // One batch request to Python; the TypeScript model is the fallback.
    const ml = await this.ml?.post<{ results: Array<ForecastResult & { variantId: number }> }>(
      '/api/forecast',
      { items: eligible.map(([variantId, points]) => ({ variantId, points: points.map((p) => ({ date: p.date.toISOString(), price: p.price })) })) },
      15000,
    );
    const engine: 'ml' | 'rules' = ml?.results?.length === eligible.length ? 'ml' : 'rules';
    const results = engine === 'ml' ? ml!.results : eligible.map(([variantId, points]) => ({ ...forecastFromObservations(points), variantId }));

    const generatedAt = new Date();
    const rows = results
      .filter((r) => r.eligible)
      .map((r) => ({
        variantId: r.variantId,
        direction: r.direction!,
        currentPrice: r.currentPrice!,
        predictedPrice: r.predictedPrice!,
        expectedChangePct: r.expectedChangePct!,
        mape: r.mape ?? null,
        observations: r.observations,
        horizonDays: r.horizonDays ?? businessRules.forecastHorizonDays,
        model: 'holt-linear',
        engine,
        points: r.points ?? [],
        generatedAt,
      }));
    await this.dataSource.transaction(async (manager) => {
      await manager.clear(PriceForecast);
      for (let i = 0; i < rows.length; i += 200) await manager.insert(PriceForecast, rows.slice(i, i + 200));
      await this.audit?.record(
        { action: 'forecast.refreshed', entityType: 'forecast', actor: actor ?? null, summary: `Forecasts refreshed for ${rows.length} variants (${engine === 'ml' ? 'Python model' : 'TypeScript fallback'}).`, details: { variants: rows.length, skipped: byVariant.size - rows.length, engine } },
        manager,
      );
    });
    return { forecast: rows.length, skipped: byVariant.size - rows.length, engine, generatedAt };
  }

  /** Product page: one forecast per variant, or why there is none. */
  async forProduct(slug: string) {
    const product = await this.dataSource.getRepository(Product).findOne({ where: { slug }, relations: { variants: true } });
    if (!product) throw new NotFoundException('Product not found.');
    const forecasts = await this.dataSource.getRepository(PriceForecast).findBy(product.variants.map((v) => ({ variantId: v.id })));
    const counts = await this.verifiedCounts(product.variants.map((v) => v.id));
    // Last 30 days of daily median verified prices, drawn before the forecast line.
    const recent = await this.observationsByVariant(new Date(), product.variants.map((v) => v.id), 30);
    return {
      productId: product.id,
      horizonDays: businessRules.forecastHorizonDays,
      minObservations: businessRules.forecastMinObservations,
      variants: [...product.variants]
        .sort((a, b) => a.id - b.id)
        .map((v) => {
          const f = forecasts.find((x) => x.variantId === v.id);
          return f
            ? { variantId: v.id, label: v.label, eligible: true, direction: f.direction, directionLabel: DIRECTION_LABELS[f.direction], currentPrice: f.currentPrice, predictedPrice: f.predictedPrice, expectedChangePct: f.expectedChangePct, mape: f.mape, observations: f.observations, engine: f.engine, generatedAt: f.generatedAt, points: f.points, history: dailySeries(recent.get(v.id) ?? []) }
            : { variantId: v.id, label: v.label, eligible: false, observations: counts.get(v.id) ?? 0, reason: `Needs at least ${businessRules.forecastMinObservations} verified observations.` };
        }),
    };
  }

  /** Backtest report: average MAPE over every forecast on the seeded data. */
  async summary() {
    const rows = await this.dataSource.getRepository(PriceForecast).find();
    const withMape = rows.filter((r) => r.mape !== null).map((r) => r.mape!);
    const avg = withMape.length ? Math.round((withMape.reduce((s, m) => s + m, 0) / withMape.length) * 100) / 100 : null;
    const sorted = [...withMape].sort((a, b) => a - b);
    return {
      variants: rows.length,
      averageMape: avg,
      medianMape: sorted.length ? sorted[Math.floor(sorted.length / 2)] : null,
      byDirection: {
        likely_to_drop: rows.filter((r) => r.direction === 'likely_to_drop').length,
        stable: rows.filter((r) => r.direction === 'stable').length,
        likely_to_rise: rows.filter((r) => r.direction === 'likely_to_rise').length,
      },
      engine: rows[0]?.engine ?? null,
      generatedAt: rows[0]?.generatedAt ?? null,
      model: 'Holt linear exponential smoothing (alpha 0.3, beta 0.1) on daily median verified prices',
      horizonDays: businessRules.forecastHorizonDays,
      backtestDays: businessRules.forecastBacktestDays,
    };
  }

  private async verifiedCounts(variantIds: number[]) {
    if (variantIds.length === 0) return new Map<number, number>();
    const rows = await this.dataSource
      .getRepository(PriceObservation)
      .createQueryBuilder('obs')
      .innerJoin('obs.listing', 'listing')
      .select('listing.variantId', 'variantId')
      .addSelect('COUNT(*)', 'n')
      .where('listing.variantId IN (:...ids)', { ids: variantIds })
      .andWhere('obs.verified = :v', { v: true })
      .groupBy('listing.variantId')
      .getRawMany<{ variantId: number; n: string | number }>();
    return new Map(rows.map((r) => [Number(r.variantId), Number(r.n)]));
  }
}
