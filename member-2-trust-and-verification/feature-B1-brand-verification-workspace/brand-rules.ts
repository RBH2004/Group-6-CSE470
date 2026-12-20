/**
 * B1 – pure rules for brand verification and the team workspace. No database.
 */
import { businessRules } from './rules.config.js';

const HOUR_MS = 60 * 60 * 1000;

/** "https://www.Samsung.com/bd/" -> "samsung.com". Returns '' for input that is not a domain. */
export function normalizeDomain(input: string): string {
  const host = input
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/^www\./, '')
    .split(/[/?#:]/)[0];
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : '';
}

/**
 * Proof of ownership: the contact email must be on the brand's official domain
 * (or a sub-domain of it). "rep@bd.samsung.com" matches "samsung.com"; "rep@gmail.com" never does.
 */
export function emailMatchesDomain(email: string, domain: string): boolean {
  const official = normalizeDomain(domain);
  const at = email.trim().toLowerCase().split('@');
  if (!official || at.length !== 2 || !at[1]) return false;
  const host = at[1];
  return host === official || host.endsWith(`.${official}`);
}

/** Free webmail can never prove brand ownership. */
const FREE_MAIL = ['gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'live.com', 'icloud.com', 'proton.me', 'protonmail.com'];
export function isFreeMailDomain(domain: string): boolean {
  return FREE_MAIL.includes(normalizeDomain(domain));
}

export type ApplicationState = 'Submitted' | 'Approved' | 'Rejected';

/** Only a Submitted application can be decided; a rejection must give a reason. */
export function canDecide(state: ApplicationState, decision: 'approve' | 'reject', reason?: string): { ok: true } | { ok: false; error: string } {
  if (state !== 'Submitted') return { ok: false, error: `This application is already ${state}.` };
  if (decision === 'reject' && !(reason && reason.trim().length >= 5)) return { ok: false, error: 'A rejection needs a reason (at least 5 characters).' };
  return { ok: true };
}

export function inviteExpiresAt(createdAt: Date): Date {
  return new Date(createdAt.getTime() + businessRules.inviteExpiryHours * HOUR_MS);
}

export type InviteState = 'Pending' | 'Accepted' | 'Revoked' | 'Expired';

export function inviteState(invite: { expiresAt: Date; acceptedAt: Date | null; revokedAt: Date | null }, now: Date = new Date()): InviteState {
  if (invite.acceptedAt) return 'Accepted';
  if (invite.revokedAt) return 'Revoked';
  if (now.getTime() > invite.expiresAt.getTime()) return 'Expired';
  return 'Pending';
}
