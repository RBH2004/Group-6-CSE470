/** Shared helpers for the feature views. Every call goes to the NestJS REST API under /api. */

export interface Me {
  id: number;
  name: string;
  email: string;
  role: 'customer' | 'moderator' | 'brand_admin' | 'brand_analyst' | 'admin';
  trustScore: number;
  brandId?: number | null;
}

export type Flash = (type: 'success' | 'danger' | 'info', text: string) => void;

/** fetch + JSON + readable error message (Nest returns `message` as a string or a list). */
export async function api<T = any>(url: string, init?: RequestInit): Promise<{ ok: boolean; data: T; error: string }> {
  const res = await fetch(url, { credentials: 'same-origin', ...init });
  const data = await res.json().catch(() => ({}));
  const raw = (data as any)?.message;
  const error = res.ok ? '' : Array.isArray(raw) ? raw.join(' ') : raw ?? `Request failed (${res.status})`;
  return { ok: res.ok, data, error };
}

export const jsonBody = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export const taka = (value: number | null | undefined) => (value === null || value === undefined ? '—' : `৳${Number(value).toLocaleString('en-BD')}`);

export const isModeratorRole = (me: Me | null) => me?.role === 'moderator' || me?.role === 'admin';

/** Brand Admins and Brand Analysts both see the Brand tools; only admins can change things. */
export const isBrandRole = (me: Me | null) => me?.role === 'brand_admin' || me?.role === 'brand_analyst';

export const roleLabel: Record<Me['role'], string> = {
  customer: 'Customer',
  moderator: 'Moderator',
  brand_admin: 'Brand Admin',
  brand_analyst: 'Brand Analyst',
  admin: 'Admin',
};

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');
