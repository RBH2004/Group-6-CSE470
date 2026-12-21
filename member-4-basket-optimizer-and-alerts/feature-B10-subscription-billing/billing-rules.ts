/**
 * B10 – plan limits and the payment sandbox. Pure; no real money ever moves.
 *
 * Sandbox test cards (like Stripe's test mode):
 *   4242 4242 4242 4242 -> payment succeeds
 *   4000 0000 0000 0002 -> card declined
 *   4000 0000 0000 9995 -> insufficient funds
 * Any other number that passes the Luhn check succeeds; one that fails it is rejected.
 */
import { businessRules } from './rules.config.js';

export type PlanCode = 'free' | 'pro';

export interface PlanLimits {
  maxCompetitors: number;
  maxUploadRows: number;
  maxUploadBytes: number;
  monthlyExports: number;
}

/** Seeded into the plans table; the server always reads limits from the table. */
export const planCatalog: Array<{ code: PlanCode; name: string; priceMonthly: number; description: string } & PlanLimits> = [
  { code: 'free', name: 'Free', priceMonthly: 0, description: 'For trying BrandTruth with a small catalog.', maxCompetitors: 3, maxUploadRows: 200, maxUploadBytes: 100 * 1024, monthlyExports: 2 },
  { code: 'pro', name: 'Pro', priceMonthly: 4900, description: 'For brand teams that track the market every week.', maxCompetitors: 25, maxUploadRows: 5000, maxUploadBytes: 2 * 1024 * 1024, monthlyExports: 100 },
];

export function luhnValid(cardNumber: string): boolean {
  const digits = cardNumber.replace(/\D/g, '');
  if (digits.length < 12 || digits.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

export type SandboxResult = { status: 'succeeded'; reference: string } | { status: 'failed'; reason: string };

export function sandboxCharge(cardNumber: string, reference: string): SandboxResult {
  const digits = cardNumber.replace(/\D/g, '');
  if (!luhnValid(digits)) return { status: 'failed', reason: 'Invalid card number.' };
  if (digits === '4000000000000002') return { status: 'failed', reason: 'Card declined (sandbox test card).' };
  if (digits === '4000000000009995') return { status: 'failed', reason: 'Insufficient funds (sandbox test card).' };
  return { status: 'succeeded', reference };
}

export function invoiceNumber(issuedAt: Date, sequence: number): string {
  return `${businessRules.invoicePrefix}-${issuedAt.getFullYear()}-${String(sequence).padStart(4, '0')}`;
}

/** Returns an error message when `used + adding` would pass `limit`, otherwise null. */
export function limitError(what: string, used: number, adding: number, limit: number, plan: string): string | null {
  return used + adding > limit ? `Your ${plan} plan allows ${limit} ${what}. Upgrade to Pro for more.` : null;
}
