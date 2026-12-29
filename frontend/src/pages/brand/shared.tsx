import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight, EyeOff, Lock, Minus } from 'lucide-react';
import { api, type Flash, type Me } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Notice } from '@/components/ui/misc';
import { cn } from '@/lib/utils';

/** Every Brand page gets the signed-in brand member and the toast helper. */
export interface BrandPageProps {
  me: Me;
  flash: Flash;
}

export const isBrandAdmin = (me: Me) => me.role === 'brand_admin';

/** GET a brand API and keep the result; reload() after a change. */
export function useApi<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    if (!url) return;
    setLoading(true);
    const res = await api<T>(url);
    setLoading(false);
    if (res.ok) {
      setData(res.data);
      setError('');
    } else setError(res.error);
  }, [url]);
  useEffect(() => {
    reload();
  }, [reload]);
  return { data, error, loading, reload, setData };
}

/** Analysts see the same screens, read-only (B1). */
export function ReadOnlyNotice({ me, what }: { me: Me; what: string }) {
  if (isBrandAdmin(me)) return null;
  return (
    <Notice icon={Lock} className="mb-4">
      You are a Brand Analyst, so you can view {what} but only the Brand Admin can change it.
    </Notice>
  );
}

export function LoadError({ error }: { error: string }) {
  if (!error) return null;
  return <Notice tone="danger" className="mb-4">{error}</Notice>;
}

export function KpiCard({ label, value, hint, className }: { label: ReactNode; value: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <Card className={cn('p-4', className)}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="tabular mt-1 text-xl font-semibold tracking-tight">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </Card>
  );
}

/** "+12.5%" with an arrow; green/red only where the direction is clearly good or bad. */
export function Change({ value, goodWhen = 'up' }: { value: number | null | undefined; goodWhen?: 'up' | 'down' | 'none' }) {
  if (value === null || value === undefined) return <span className="text-muted-foreground">—</span>;
  const Icon = value > 0 ? ArrowUpRight : value < 0 ? ArrowDownRight : Minus;
  const good = goodWhen === 'none' || value === 0 ? null : (value > 0) === (goodWhen === 'up');
  return (
    <span className={cn('tabular inline-flex items-center gap-0.5 font-medium', good === true && 'text-emerald-700', good === false && 'text-red-600', good === null && 'text-zinc-700')}>
      <Icon className="size-3.5" />
      {value > 0 ? '+' : ''}
      {value}%
    </span>
  );
}

export function Suppressed() {
  return (
    <Badge tone="outline" title="Fewer than 5 customers: hidden to protect privacy">
      <EyeOff /> &lt;5 customers
    </Badge>
  );
}

export const fmtDate = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

export const fmtWeek = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export const num = (v: number | null | undefined, digits = 0) =>
  v === null || v === undefined ? '—' : Number(v).toLocaleString('en-BD', { maximumFractionDigits: digits });

/** Reads a chosen CSV file as text (uploads are sent as JSON { fileName, csv }). */
export function readFileText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

/** Downloads a CSV from the API, showing the server's message (e.g. an export limit) if it fails. */
export async function downloadCsv(url: string, fileName: string, flash: Flash) {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const raw = (body as any)?.message;
    flash('danger', Array.isArray(raw) ? raw.join(' ') : raw ?? `Download failed (${res.status})`);
    return false;
  }
  const blob = await res.blob();
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(link.href);
  return true;
}

/** Shared chart styling, matching the product price chart. */
export const axisTick = { fontSize: 11, fill: '#71717a' };
export const gridStroke = '#f0f0f1';
export const SERIES = ['var(--color-series-1)', 'var(--color-series-2)', 'var(--color-series-3)'];
export const SENTIMENT_COLORS = { positive: '#10b981', neutral: '#a1a1aa', negative: '#ef4444' } as const;

export function ChartTooltip({ active, payload, label, format }: { active?: boolean; payload?: any[]; label?: any; format?: (v: number, name: string) => string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-lg">
      {label !== undefined && <div className="mb-1 text-muted-foreground">{typeof label === 'string' && /^\d{4}-\d{2}-\d{2}/.test(label) ? fmtWeek(label) : label}</div>}
      {payload.map((p) => (
        <div key={p.dataKey ?? p.name} className="flex items-center gap-2">
          <span className="size-2 rounded-full" style={{ background: p.color ?? p.fill ?? p.stroke }} />
          <span className="text-muted-foreground">{p.name}</span>
          <span className="tabular ml-auto pl-3 font-semibold">{format ? format(Number(p.value), p.name) : num(p.value, 1)}</span>
        </div>
      ))}
    </div>
  );
}

export function Legend({ items }: { items: Array<{ label: string; color: string; dashed?: boolean }> }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-600">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span className={cn('h-0.5 w-3 rounded-full', i.dashed && 'border-t border-dashed bg-transparent')} style={i.dashed ? { borderColor: i.color } : { background: i.color }} /> {i.label}
        </span>
      ))}
    </div>
  );
}
