/**
 * P3 – suspicious price & manipulation detection (pure functions).
 *
 * Three detectors, each documented with its threshold in businessRules:
 *   1. Price outlier : z = (price - mean) / stdDev of the last 30 days of VERIFIED prices
 *                      for the same variant; |z| > 3 is an outlier (needs >= 5 points).
 *                      The Python service adds an isolation-forest score (see anomaly.py).
 *   2. Burst         : more than 10 submissions from one account inside any 60-minute window.
 *   3. Collusion     : two accounts that confirmed each other's submissions 3+ times in total
 *                      (and at least once in each direction).
 */
import { businessRules } from './rules.config.js';

export interface ZScoreResult {
  z: number | null;
  mean: number | null;
  stdDev: number | null;
  points: number;
  outlier: boolean;
}

export function zScore(price: number, history: number[]): ZScoreResult {
  const points = history.length;
  if (points < businessRules.anomalyMinPoints) return { z: null, mean: null, stdDev: null, points, outlier: false };
  const mean = history.reduce((s, p) => s + p, 0) / points;
  const variance = history.reduce((s, p) => s + (p - mean) ** 2, 0) / points;
  // A perfectly flat history would give stdDev 0; 1 % of the mean keeps z finite.
  const stdDev = Math.max(Math.sqrt(variance), mean * 0.01);
  const z = (price - mean) / stdDev;
  const r = (x: number) => Math.round(x * 100) / 100;
  return { z: r(z), mean: r(mean), stdDev: r(stdDev), points, outlier: Math.abs(z) > businessRules.anomalyZThreshold };
}

/** Severity 1 (low) – 4 (critical) used to sort the moderation queue. */
export function outlierSeverity(z: number | null): 1 | 2 | 3 | 4 {
  const a = Math.abs(z ?? 0);
  if (a > 8) return 4;
  if (a > 5) return 3;
  if (a > businessRules.anomalyZThreshold) return 2;
  return 1;
}

export interface BurstResult {
  userId: number;
  count: number;
  windowStart: Date;
  windowEnd: Date;
}

/** Accounts with more than `burstMaxPerHour` submissions inside any sliding 60-minute window. */
export function detectBursts(submissions: Array<{ userId: number; createdAt: Date }>): BurstResult[] {
  const byUser = new Map<number, Date[]>();
  for (const s of submissions) byUser.set(s.userId, [...(byUser.get(s.userId) ?? []), s.createdAt]);
  const hour = 60 * 60 * 1000;
  const results: BurstResult[] = [];
  for (const [userId, dates] of byUser) {
    const sorted = dates.map((d) => d.getTime()).sort((a, b) => a - b);
    let best = { count: 0, start: 0, end: 0 };
    let left = 0;
    for (let right = 0; right < sorted.length; right += 1) {
      while (sorted[right] - sorted[left] >= hour) left += 1;
      const count = right - left + 1;
      if (count > best.count) best = { count, start: sorted[left], end: sorted[right] };
    }
    if (best.count > businessRules.burstMaxPerHour) {
      results.push({ userId, count: best.count, windowStart: new Date(best.start), windowEnd: new Date(best.end) });
    }
  }
  return results;
}

export interface CollusionPair {
  userA: number;
  userB: number;
  aConfirmedB: number;
  bConfirmedA: number;
  total: number;
}

/**
 * Pairs of accounts that keep confirming each other.
 * Input: every confirm vote with the voter and the submission's author.
 */
export function findCollusionPairs(confirms: Array<{ voterId: number; authorId: number }>): CollusionPair[] {
  const counts = new Map<string, number>();
  for (const c of confirms) {
    if (c.voterId === c.authorId) continue;
    const key = `${c.voterId}>${c.authorId}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const pairs: CollusionPair[] = [];
  const seen = new Set<string>();
  for (const key of counts.keys()) {
    const [a, b] = key.split('>').map(Number);
    const pairKey = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (seen.has(pairKey)) continue;
    seen.add(pairKey);
    const [userA, userB] = a < b ? [a, b] : [b, a];
    const aConfirmedB = counts.get(`${userA}>${userB}`) ?? 0;
    const bConfirmedA = counts.get(`${userB}>${userA}`) ?? 0;
    const total = aConfirmedB + bConfirmedA;
    if (aConfirmedB > 0 && bConfirmedA > 0 && total >= businessRules.collusionMinMutualConfirms) {
      pairs.push({ userA, userB, aConfirmedB, bConfirmedA, total });
    }
  }
  return pairs;
}
