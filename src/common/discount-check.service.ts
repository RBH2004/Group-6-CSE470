import { Injectable } from '@nestjs/common';
import { businessRules } from './rules.config.js';

export interface PriceHistoryEntry {
  price: number;
  date: string; // YYYY-MM-DD or ISO date-time
  channel: string;
  store?: string;
  verified?: boolean;
}

export interface DiscountEvaluationResult {
  verdict: 'Genuine' | 'Inflated' | 'Insufficient data';
  highestVerifiedPrice: number | null;
  highestVerifiedDate: string | null;
  highestVerifiedChannel: string | null;
  highestVerifiedStore: string | null;
  verifiedObservations: number;
  windowDays: number;
  claimedDiscountPercent: number;
  message: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * C3 – fake discount checker (SRS R3).
 * A "Was X, Now Y" claim is Inflated when X is above the highest VERIFIED price
 * of the previous 30 days. Fewer than 5 verified prices in that window gives
 * "Insufficient data". Pure logic: the caller passes the history in.
 */
@Injectable()
export class DiscountCheckService {
  evaluate(claimedOriginalPrice: number, currentPrice: number, history: PriceHistoryEntry[], now: Date = new Date()): DiscountEvaluationResult {
    const windowDays = businessRules.inflationWindowDays;
    const since = now.getTime() - windowDays * DAY_MS;
    // Only rows explicitly marked verified count; a missing flag is NOT treated as verified.
    const window = history.filter((item) => item.verified === true && new Date(item.date).getTime() >= since && new Date(item.date).getTime() <= now.getTime());
    const claimedDiscountPercent = claimedOriginalPrice > 0 ? Math.round(((claimedOriginalPrice - currentPrice) / claimedOriginalPrice) * 1000) / 10 : 0;
    const base = { verifiedObservations: window.length, windowDays, claimedDiscountPercent };

    if (window.length < businessRules.minObservationsForStats) {
      return {
        ...base,
        verdict: 'Insufficient data',
        highestVerifiedPrice: null,
        highestVerifiedDate: null,
        highestVerifiedChannel: null,
        highestVerifiedStore: null,
        message: `Only ${window.length} verified price(s) in the last ${windowDays} days; at least ${businessRules.minObservationsForStats} are needed to judge this discount.`,
      };
    }

    const highest = window.reduce((max, item) => (item.price > max.price ? item : max), window[0]);
    const evidence = {
      highestVerifiedPrice: highest.price,
      highestVerifiedDate: highest.date.slice(0, 10),
      highestVerifiedChannel: highest.channel,
      highestVerifiedStore: highest.store ?? null,
    };

    if (claimedOriginalPrice > highest.price) {
      return {
        ...base,
        ...evidence,
        verdict: 'Inflated',
        message: `Claimed original price ৳${claimedOriginalPrice.toLocaleString('en-BD')} is above the highest verified price of the last ${windowDays} days (৳${highest.price.toLocaleString('en-BD')} on ${evidence.highestVerifiedDate}${highest.store ? ` at ${highest.store}` : ''}).`,
      };
    }

    return {
      ...base,
      ...evidence,
      verdict: 'Genuine',
      message: `The product really sold for up to ৳${highest.price.toLocaleString('en-BD')} in the last ${windowDays} days, so a "was" price of ৳${claimedOriginalPrice.toLocaleString('en-BD')} is believable (${claimedDiscountPercent}% off).`,
    };
  }
}
