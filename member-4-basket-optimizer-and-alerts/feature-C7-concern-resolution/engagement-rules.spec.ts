import { describe, expect, it } from 'vitest';
import { canTransition, isValidRating, maskedCustomerLabel, ratingSummary, shouldEscalate, stripPii } from './engagement-rules.js';

describe('C7 concern rules', () => {
  const raised = new Date('2026-12-01T10:00:00Z');

  it('SRS test: an Open concern escalates after 5 days without a brand reply', () => {
    expect(shouldEscalate({ status: 'Open', createdAt: raised }, new Date('2026-12-06T09:59:00Z'))).toBe(false);
    expect(shouldEscalate({ status: 'Open', createdAt: raised }, new Date('2026-12-06T10:00:00Z'))).toBe(true);
  });

  it('does not escalate once the brand has responded', () => {
    expect(shouldEscalate({ status: 'Responded', createdAt: raised }, new Date('2026-12-30T00:00:00Z'))).toBe(false);
  });

  it('allows only the expected state changes', () => {
    expect(canTransition('Open', 'Responded', 'brand')).toBe(true);
    expect(canTransition('Escalated', 'Responded', 'brand')).toBe(true);
    expect(canTransition('Open', 'Resolved', 'brand')).toBe(false);
    expect(canTransition('Responded', 'Resolved', 'customer')).toBe(true);
    expect(canTransition('Resolved', 'Responded', 'moderator')).toBe(false);
  });

  it('masks the customer and strips contact details', () => {
    expect(maskedCustomerLabel(7)).toBe('Customer #C-0007');
    expect(stripPii('Call me on 01712-345678 or mail nabila@example.com')).toBe('Call me on [phone removed] or mail [email removed]');
  });
});

describe('C8 review rules', () => {
  it('accepts only whole ratings from 1 to 5', () => {
    expect([1, 5].every(isValidRating)).toBe(true);
    expect([0, 6, 3.5].some(isValidRating)).toBe(false);
  });

  it('computes the average and the 1–5 star distribution', () => {
    expect(ratingSummary([5, 4, 4, 2])).toEqual({ average: 3.8, count: 4, distribution: { 1: 0, 2: 1, 3: 0, 4: 2, 5: 1 } });
    expect(ratingSummary([]).average).toBeNull();
  });
});
