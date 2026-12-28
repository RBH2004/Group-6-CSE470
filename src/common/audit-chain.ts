/**
 * P8 – tamper-evident audit log. Every entry stores the hash of the entry before it,
 * so editing or deleting any row in the database breaks the chain and verifyChain() shows where.
 *   hash = SHA-256(previousHash | action | entityType | entityId | actorId | summary | details | createdAt)
 */
import { createHash } from 'node:crypto';

export interface ChainEntry {
  id?: number;
  previousHash: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actorId: number | null;
  summary: string;
  details: string | null; // JSON text
  createdAt: Date;
  hash: string;
}

export const GENESIS_HASH = '0'.repeat(64);

export function hashEntry(entry: Omit<ChainEntry, 'hash' | 'id'>): string {
  const payload = [
    entry.previousHash,
    entry.action,
    entry.entityType,
    entry.entityId ?? '',
    entry.actorId ?? '',
    entry.summary,
    entry.details ?? '',
    new Date(entry.createdAt).toISOString(),
  ].join('|');
  return createHash('sha256').update(payload).digest('hex');
}

/** Entries must be in id order. Returns the first broken id, if any. */
export function verifyChain(entries: ChainEntry[]): { valid: boolean; checked: number; brokenAt: number | null; reason: string | null } {
  let previous = GENESIS_HASH;
  for (const entry of entries) {
    if (entry.previousHash !== previous) return { valid: false, checked: entries.length, brokenAt: entry.id ?? null, reason: 'An entry before this one was changed or deleted.' };
    if (hashEntry(entry) !== entry.hash) return { valid: false, checked: entries.length, brokenAt: entry.id ?? null, reason: 'This entry was changed after it was written.' };
    previous = entry.hash;
  }
  return { valid: true, checked: entries.length, brokenAt: null, reason: null };
}
