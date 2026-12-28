/**
 * P4 – contributor & source trust (pure functions).
 *
 * Contributor score (stored on User.trustScore, used as the C5 vote weight):
 *   starts at 1.0; +0.2 when a submission is verified; −0.3 when one is rejected;
 *   +0.3 back when a rejection is overturned on appeal; −0.5 for confirmed manipulation
 *   (burst / collusion); always kept between 0.2 and 3.0.
 * Levels (thresholds in businessRules.trustLevels):
 *   Restricted < 0.6 ≤ Newcomer < 1.2 ≤ Contributor < 2.0 ≤ Trusted < 2.6 ≤ Guardian
 *
 * Source score (stores): share of decided prices at that store that held up, with a
 * Laplace prior so a store with little data starts near 50 %:
 *   score = (confirmed + 1) / (confirmed + rejected + 2)
 */
import { businessRules } from './rules.config.js';

export type TrustLevel = 'Restricted' | 'Newcomer' | 'Contributor' | 'Trusted' | 'Guardian';

export function levelFor(score: number): { level: TrustLevel; min: number; nextLevel: TrustLevel | null; nextAt: number | null } {
  const levels = businessRules.trustLevels;
  let index = 0;
  for (let i = 0; i < levels.length; i += 1) if (score >= levels[i].min) index = i;
  const next = levels[index + 1];
  return { level: levels[index].level as TrustLevel, min: levels[index].min, nextLevel: (next?.level as TrustLevel) ?? null, nextAt: next?.min ?? null };
}

export interface ContributorStats {
  verified: number;
  rejected: number;
  pending: number;
  votes: number;
  correctVotes: number; // votes that agreed with the final outcome
}

export interface Badge {
  code: string;
  label: string;
  description: string;
}

export function badgesFor(stats: ContributorStats): Badge[] {
  const badges: Badge[] = [];
  const decided = stats.verified + stats.rejected;
  if (stats.verified >= 1) badges.push({ code: 'first_verified', label: 'First verified price', description: 'One of your prices was verified.' });
  if (stats.verified >= 10) badges.push({ code: 'ten_verified', label: '10 verified prices', description: 'Ten of your prices were verified.' });
  if (decided >= 5 && stats.verified / decided >= 0.9) badges.push({ code: 'accurate', label: 'Accurate reporter', description: '90 %+ of your decided prices were verified (5+ decided).' });
  if (stats.votes >= 20) badges.push({ code: 'verifier', label: 'Community verifier', description: 'Voted on 20+ submissions.' });
  if (stats.votes >= 5 && stats.correctVotes / stats.votes >= 0.8) badges.push({ code: 'sharp_eye', label: 'Sharp eye', description: '80 %+ of your votes matched the final outcome (5+ votes).' });
  return badges;
}

export function sourceScore(confirmed: number, rejected: number): { score: number; level: 'High' | 'Medium' | 'Low'; basis: number } {
  const score = Math.round(((confirmed + 1) / (confirmed + rejected + 2)) * 1000) / 1000;
  return { score, level: score >= 0.8 ? 'High' : score >= 0.6 ? 'Medium' : 'Low', basis: confirmed + rejected };
}

/** Same clamp as TrustService.updateTrust, but for any delta (appeals, manipulation). */
export function applyDelta(current: number, delta: number): number {
  const next = Math.min(Math.max(current + delta, businessRules.minTrust), businessRules.maxTrust);
  return Math.round(next * 100) / 100;
}
