/**
 * Pure functions for C4 and C5. No database, no Nest — so they are easy to
 * unit-test and easy to explain. The services call these and then save results.
 */
import { businessRules } from './rules.config.js';

// ---------- C4: price sanity check ----------

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

/** Relative distance from the median: 0.25 means 25 % above or below. */
export function deviationFromMedian(price: number, medianPrice: number): number {
  return Math.abs(price - medianPrice) / medianPrice;
}

/** True when a submitted price is too far from the verified median and must go to moderators. */
export function isSuspiciousPrice(price: number, medianPrice: number | null): boolean {
  if (medianPrice === null || medianPrice <= 0) return false; // no verified data yet: nothing to compare with
  return deviationFromMedian(price, medianPrice) > businessRules.maxPercentDeltaForFlag;
}

/** True when `candidate` is within the duplicate window (24 h) of `existing`. */
export function isWithinDuplicateWindow(existing: Date, candidate: Date): boolean {
  const windowMs = businessRules.duplicateWindowHours * 60 * 60 * 1000;
  return Math.abs(existing.getTime() - candidate.getTime()) < windowMs;
}

// ---------- C5: weighted community vote ----------

export interface WeightedVote {
  decision: 'confirm' | 'dispute';
  weight: number; // voter's trust score when they voted
}

export interface VoteSummary {
  confirmScore: number;
  disputeCount: number;
}

export type VoteOutcome = 'verified' | 'moderation' | 'pending';

export function summarizeVotes(votes: WeightedVote[]): VoteSummary {
  const confirmScore = votes.filter((v) => v.decision === 'confirm').reduce((sum, v) => sum + v.weight, 0);
  const disputeCount = votes.filter((v) => v.decision === 'dispute').length;
  return { confirmScore: Math.round(confirmScore * 100) / 100, disputeCount };
}

/**
 * Disputes are checked first: two disputes always go to a human moderator,
 * even if the confirm score is already high. Otherwise a confirm score of
 * at least 3.0 verifies the price.
 */
export function decideOutcome(summary: VoteSummary): VoteOutcome {
  if (summary.disputeCount >= businessRules.disputesForModeration) return 'moderation';
  if (summary.confirmScore >= businessRules.verificationThreshold) return 'verified';
  return 'pending';
}
