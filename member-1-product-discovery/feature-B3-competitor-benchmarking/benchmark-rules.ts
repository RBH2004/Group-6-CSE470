/**
 * B3 – competitor price benchmarking. Pure maths, no database.
 *
 *   price index = own price / average competitor price × 100
 *   100 = priced the same as the competitors, 110 = 10 % dearer, 90 = 10 % cheaper.
 */
import { businessRules } from './rules.config.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export const round1 = (n: number) => Math.round(n * 10) / 10;
export const mean = (values: number[]) => (values.length ? values.reduce((s, v) => s + v, 0) / values.length : null);

export function priceIndex(ownPrice: number | null, competitorPrices: number[]): number | null {
  const avg = mean(competitorPrices);
  if (ownPrice === null || avg === null || avg === 0) return null;
  return round1((ownPrice / avg) * 100);
}

export interface EquivalentCandidate {
  productId: number;
  name: string;
  brand: string;
  brandId: number;
  categoryId: number;
  price: number | null;
}

/**
 * "Auto-matched equivalents": products of OTHER brands in the SAME category whose
 * typical price is within ±35 % of ours, closest price first.
 */
export function suggestEquivalents(own: { productId: number; brandId: number; categoryId: number; price: number | null }, candidates: EquivalentCandidate[], limit = 5) {
  if (own.price === null) return [];
  const band = businessRules.autoMatchPriceBand;
  return candidates
    .filter((c) => c.brandId !== own.brandId && c.categoryId === own.categoryId && c.price !== null)
    .map((c) => ({ ...c, gapPercent: round1(((c.price! - own.price!) / own.price!) * 100) }))
    .filter((c) => Math.abs(c.gapPercent) <= band * 100)
    .sort((a, b) => Math.abs(a.gapPercent) - Math.abs(b.gapPercent))
    .slice(0, limit)
    .map((c) => ({ ...c, similarity: round1(100 - Math.abs(c.gapPercent)) }));
}

export interface DatedPrice {
  date: Date;
  price: number;
}

/**
 * Splits [from, to] into 7-day buckets and returns, per bucket, the average own price,
 * the average competitor price, the index and the % gap. Buckets with no data on one
 * side have a null index (shown as a gap in the chart).
 */
export function weeklyIndexSeries(own: DatedPrice[], competitors: DatedPrice[], from: Date, to: Date) {
  const series: Array<{ weekStart: string; own: number | null; competitors: number | null; index: number | null; gapPercent: number | null }> = [];
  for (let start = from.getTime(); start < to.getTime(); start += 7 * DAY_MS) {
    const end = Math.min(start + 7 * DAY_MS, to.getTime() + 1);
    const inBucket = (p: DatedPrice) => p.date.getTime() >= start && p.date.getTime() < end;
    const o = mean(own.filter(inBucket).map((p) => p.price));
    const c = mean(competitors.filter(inBucket).map((p) => p.price));
    const index = o !== null && c !== null ? priceIndex(o, [c]) : null;
    series.push({
      weekStart: new Date(start).toISOString().slice(0, 10),
      own: o === null ? null : Math.round(o),
      competitors: c === null ? null : Math.round(c),
      index,
      gapPercent: index === null ? null : round1(index - 100),
    });
  }
  return series;
}
