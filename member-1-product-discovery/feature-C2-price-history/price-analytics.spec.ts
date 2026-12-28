import { describe, expect, it } from 'vitest';
import { buyTiming, isStale, percentile, priceStats } from './price-analytics.js';

describe('C2 price analytics', () => {
  const history = [100, 110, 120, 130, 140, 150, 160, 170, 180]; // P25 = 120, P75 = 160

  it('computes percentiles with linear interpolation', () => {
    expect(percentile(history, 25)).toBe(120);
    expect(percentile(history, 75)).toBe(160);
    expect(percentile([10, 20, 30, 40], 25)).toBe(17.5);
    expect(percentile([], 50)).toBeNull();
  });

  it('labels Good at or below P25, High at or above P75, Fair in between', () => {
    expect(buyTiming(history, 120).label).toBe('Good');
    expect(buyTiming(history, 140).label).toBe('Fair');
    expect(buyTiming(history, 160).label).toBe('High');
  });

  it('says "Not enough data" with fewer than 5 observations or no current verified price', () => {
    expect(buyTiming([100, 110, 120, 130], 100).label).toBe('Not enough data');
    expect(buyTiming(history, null).label).toBe('Not enough data');
  });

  it('gives low, high and mean', () => {
    expect(priceStats([100, 200, 300])).toEqual({ low: 100, high: 300, mean: 200, count: 3 });
  });

  it('marks online prices stale after 14 days and shop prices after 30', () => {
    const now = new Date('2026-12-14T00:00:00Z');
    expect(isStale('online', new Date('2026-11-29T00:00:00Z'), now)).toBe(true); // 15 days
    expect(isStale('in_store', new Date('2026-11-29T00:00:00Z'), now)).toBe(false);
  });
});
