import { describe, expect, it } from 'vitest';
import {
  decideOutcome,
  isSuspiciousPrice,
  isWithinDuplicateWindow,
  median,
  summarizeVotes,
} from './community-rules.js';

describe('C4 price checks', () => {
  it('computes the median of odd and even lists', () => {
    expect(median([300, 100, 200])).toBe(200);
    expect(median([100, 200, 300, 400])).toBe(250);
    expect(median([])).toBeNull();
  });

  it('flags a price more than 60% away from the verified median', () => {
    expect(isSuspiciousPrice(1000, 1000)).toBe(false);
    expect(isSuspiciousPrice(1600, 1000)).toBe(false); // exactly 60% is allowed
    expect(isSuspiciousPrice(1700, 1000)).toBe(true);
    expect(isSuspiciousPrice(300, 1000)).toBe(true); // 70% below
    expect(isSuspiciousPrice(300, null)).toBe(false); // no verified data
  });

  it('treats observations less than 24 hours apart as duplicates', () => {
    const base = new Date('2026-12-01T10:00:00Z');
    expect(isWithinDuplicateWindow(base, new Date('2026-12-02T09:59:00Z'))).toBe(true);
    expect(isWithinDuplicateWindow(base, new Date('2026-12-02T10:00:00Z'))).toBe(false);
  });
});

describe('C5 weighted voting', () => {
  it('sums confirm weights and counts disputes', () => {
    const summary = summarizeVotes([
      { decision: 'confirm', weight: 1.2 },
      { decision: 'confirm', weight: 1.1 },
      { decision: 'dispute', weight: 2.0 },
    ]);
    expect(summary).toEqual({ confirmScore: 2.3, disputeCount: 1 });
  });

  it('verifies at a confirm score of 3.0', () => {
    expect(decideOutcome({ confirmScore: 2.9, disputeCount: 0 })).toBe('pending');
    expect(decideOutcome({ confirmScore: 3.0, disputeCount: 1 })).toBe('verified');
  });

  it('sends two disputes to moderation even with a high confirm score', () => {
    expect(decideOutcome({ confirmScore: 4.5, disputeCount: 2 })).toBe('moderation');
  });
});
