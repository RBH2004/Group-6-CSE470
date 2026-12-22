import { describe, expect, it } from 'vitest';
import { DiscountCheckService, type PriceHistoryEntry } from './discount-check.service.js';

const now = new Date('2026-12-14T12:00:00Z');
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
const history = (prices: number[], verified: boolean | undefined = true): PriceHistoryEntry[] =>
  prices.map((price, i) => ({ price, date: daysAgo(i * 5 + 1), channel: 'online marketplace', store: 'Chaldal', verified }));

describe('DiscountCheckService (C3)', () => {
  const service = new DiscountCheckService();

  it('SRS test: "Was 1,500, Now 1,100" is Inflated when the 30-day verified high is 1,200', () => {
    const result = service.evaluate(1500, 1100, history([1100, 1150, 1200, 1180, 1120]), now);
    expect(result.verdict).toBe('Inflated');
    expect(result.highestVerifiedPrice).toBe(1200);
    expect(result.highestVerifiedStore).toBe('Chaldal');
  });

  it('SRS test: the same claim is Genuine when the 30-day verified high is 1,500', () => {
    expect(service.evaluate(1500, 1100, history([1100, 1500, 1450, 1400, 1300]), now).verdict).toBe('Genuine');
  });

  it('needs at least 5 verified prices in the window', () => {
    const result = service.evaluate(1500, 1100, history([1100, 1200, 1300, 1250]), now);
    expect(result.verdict).toBe('Insufficient data');
    expect(result.verifiedObservations).toBe(4);
  });

  it('ignores prices older than 30 days and rows without verified: true', () => {
    const old = [{ price: 2000, date: daysAgo(45), channel: 'x', verified: true }];
    const unflagged = history([5000, 5000, 5000]).map(({ verified, ...rest }) => rest); // no verified flag
    const result = service.evaluate(1500, 1100, [...history([1100, 1150, 1200, 1180, 1120]), ...old, ...unflagged], now);
    expect(result.verdict).toBe('Inflated');
    expect(result.highestVerifiedPrice).toBe(1200);
  });
});
