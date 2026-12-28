/**
 * C2 – pure statistics for price history and the buy-timing badge.
 * No database and no Nest here, so every rule is easy to unit-test and explain.
 */
import { businessRules } from './rules.config.js';

export type BuyTimingLabel = 'Good' | 'Fair' | 'High' | 'Not enough data';

export interface BuyTiming {
  label: BuyTimingLabel;
  currentPrice: number | null;
  p25: number | null;
  p75: number | null;
  observations: number;
  windowDays: number;
  message: string;
}

export interface PriceStats {
  low: number;
  high: number;
  mean: number;
  count: number;
}

/**
 * Percentile with linear interpolation (the same method as Excel PERCENTILE.INC).
 * percentile([10, 20, 30, 40], 25) = 17.5
 */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = (p / 100) * (sorted.length - 1);
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  const value = sorted[lower] + (sorted[upper] - sorted[lower]) * (rank - lower);
  return Math.round(value * 100) / 100;
}

export function priceStats(values: number[]): PriceStats | null {
  if (values.length === 0) return null;
  const sum = values.reduce((total, value) => total + value, 0);
  return {
    low: Math.min(...values),
    high: Math.max(...values),
    mean: Math.round((sum / values.length) * 100) / 100,
    count: values.length,
  };
}

/**
 * Buy-timing badge (SRS R2):
 *   fewer than 5 verified observations -> "Not enough data"
 *   current <= P25                     -> "Good"
 *   current >= P75                     -> "High"
 *   otherwise                          -> "Fair"
 */
export function buyTiming(history: number[], currentPrice: number | null, windowDays: number = businessRules.buyTimingWindowDays): BuyTiming {
  const base = { currentPrice, observations: history.length, windowDays };
  if (history.length < businessRules.minObservationsForStats || currentPrice === null) {
    return {
      ...base,
      label: 'Not enough data',
      p25: null,
      p75: null,
      message: `Needs at least ${businessRules.minObservationsForStats} verified prices in the last ${windowDays} days and a current verified price.`,
    };
  }
  const p25 = percentile(history, businessRules.buyTimingLowPercentile)!;
  const p75 = percentile(history, businessRules.buyTimingHighPercentile)!;
  if (currentPrice <= p25) {
    return { ...base, label: 'Good', p25, p75, message: `Current price is at or below the ${windowDays}-day 25th percentile (৳${p25}).` };
  }
  if (currentPrice >= p75) {
    return { ...base, label: 'High', p25, p75, message: `Current price is at or above the ${windowDays}-day 75th percentile (৳${p75}).` };
  }
  return { ...base, label: 'Fair', p25, p75, message: `Current price is between the 25th (৳${p25}) and 75th (৳${p75}) percentiles.` };
}

/** NFR-5: a price is stale after 14 days online or 30 days in a physical shop. */
export function isStale(channelKind: 'online' | 'in_store', observedAt: Date | null, now: Date = new Date()): boolean {
  if (!observedAt) return true;
  const limit = channelKind === 'online' ? businessRules.staleDays.online : businessRules.staleDays.inStore;
  return now.getTime() - observedAt.getTime() > limit * 24 * 60 * 60 * 1000;
}
