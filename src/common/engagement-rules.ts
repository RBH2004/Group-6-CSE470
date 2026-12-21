/**
 * Pure rules for C7 (concerns) and C8 (reviews). No database, easy to unit-test.
 */
import { businessRules } from './rules.config.js';

const DAY_MS = 24 * 60 * 60 * 1000;

// ---------- C7: concerns ----------

export type ConcernState = 'Open' | 'Responded' | 'Resolved' | 'Escalated';

/**
 * A concern escalates to moderators when it is still Open (the brand never replied)
 * 5 or more days after it was raised (SRS R7, businessRules.escalationDays).
 */
export function shouldEscalate(concern: { status: ConcernState; createdAt: Date }, now: Date = new Date()): boolean {
  if (concern.status !== 'Open') return false;
  return now.getTime() - concern.createdAt.getTime() >= businessRules.escalationDays * DAY_MS;
}

/** Which state transitions each side may make. Anything else is rejected. */
export function canTransition(from: ConcernState, to: ConcernState, actor: 'customer' | 'brand' | 'moderator'): boolean {
  if (from === to) return false;
  if (from === 'Resolved') return false; // closed for good
  if (actor === 'brand') return to === 'Responded' && (from === 'Open' || from === 'Escalated');
  if (actor === 'customer') return to === 'Resolved';
  return to === 'Resolved' || to === 'Responded'; // moderator
}

/** Brands only ever see this label, never the customer's name, email or id (NFR-4). */
export function maskedCustomerLabel(concernId: number): string {
  return `Customer #C-${String(concernId).padStart(4, '0')}`;
}

// ---------- C8: reviews ----------

export interface RatingSummary {
  average: number | null;
  count: number;
  /** How many reviews gave 1, 2, 3, 4 and 5 stars. */
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
}

export function isValidRating(rating: number): boolean {
  return Number.isInteger(rating) && rating >= businessRules.minRating && rating <= businessRules.maxRating;
}

export function ratingSummary(ratings: number[]): RatingSummary {
  const distribution: RatingSummary['distribution'] = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const rating of ratings) {
    if (isValidRating(rating)) distribution[rating as 1 | 2 | 3 | 4 | 5] += 1;
  }
  const valid = ratings.filter(isValidRating);
  const average = valid.length ? Math.round((valid.reduce((sum, r) => sum + r, 0) / valid.length) * 10) / 10 : null;
  return { average, count: valid.length, distribution };
}

/** Removes email addresses and phone numbers before a brand sees a customer's text (NFR-4). */
export function stripPii(text: string): string {
  return text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email removed]')
    .replace(/(\+?88)?0?1[3-9]\d{2}[-\s]?\d{6}\b/g, '[phone removed]');
}
