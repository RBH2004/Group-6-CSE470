import { useEffect, useState } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowDownRight, ArrowUpRight, CircleHelp, Fingerprint, Minus, Route, ShieldCheck, Store } from 'lucide-react';
import { api, taka } from '../api';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select } from '@/components/ui/form';
import { EmptyState, Notice } from '@/components/ui/misc';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { cn } from '@/lib/utils';

const fmtDay = (d: string | number | Date) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const fmtDateTime = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

// ---------- P5: 14-day forecast ----------

export interface ForecastVariant {
  variantId: number;
  label: string;
  eligible: boolean;
  reason?: string;
  observations: number;
  direction?: 'likely_to_drop' | 'stable' | 'likely_to_rise';
  directionLabel?: string;
  currentPrice?: number;
  predictedPrice?: number;
  expectedChangePct?: number;
  mape?: number | null;
  engine?: string;
  generatedAt?: string;
  points?: Array<{ day: string; price: number }>;
  history?: Array<{ day: string; price: number }>;
}

const directionStyle = {
  likely_to_drop: { tone: 'success', icon: ArrowDownRight },
  stable: { tone: 'neutral', icon: Minus },
  likely_to_rise: { tone: 'warning', icon: ArrowUpRight },
} as const;

export function ForecastBadge({ variant }: { variant: ForecastVariant | undefined }) {
  if (!variant) return <span className="text-sm text-muted-foreground">…</span>;
  if (!variant.eligible || !variant.direction) return <Badge tone="outline" title={variant.reason}><CircleHelp /> Not enough data</Badge>;
  const s = directionStyle[variant.direction];
  return <Badge tone={s.tone} className="text-xs"><s.icon /> {variant.directionLabel}</Badge>;
}

export function useForecast(slug: string) {
  const [data, setData] = useState<{ horizonDays: number; minObservations: number; variants: ForecastVariant[] } | null>(null);
  useEffect(() => {
    api(`/api/products/${slug}/forecast`).then(({ ok, data }) => setData(ok ? data : null));
  }, [slug]);
  return data;
}

export function ForecastPanel({ forecast }: { forecast: ReturnType<typeof useForecast> }) {
  const [variantId, setVariantId] = useState<number | null>(null);
  if (!forecast) return <Card><CardContent className="text-sm text-muted-foreground">Loading forecast…</CardContent></Card>;
  const v = forecast.variants.find((x) => x.variantId === variantId) ?? forecast.variants[0];
  if (!v) return <Card><EmptyState icon={CircleHelp} title="No variants" /></Card>;
  // One row per day: `actual` for the last 30 days, `forecast` for the next 14 (joined at today).
  const history = (v.history ?? []).map((p) => ({ t: new Date(p.day).getTime(), actual: p.price as number | undefined, forecast: undefined as number | undefined }));
  if (history.length) history[history.length - 1].forecast = history[history.length - 1].actual;
  const data = [...history, ...(v.points ?? []).map((p) => ({ t: new Date(p.day).getTime(), actual: undefined, forecast: p.price }))];
  const all = data.flatMap((d) => [d.actual, d.forecast]).filter((x): x is number => typeof x === 'number');
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const pad = (hi - lo) * 0.3 || hi * 0.03 || 1;
  return (
    <Card>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-auto">
            <div className="text-[13px] font-semibold">Next {forecast.horizonDays} days</div>
            <div className="text-xs text-muted-foreground">Holt's linear smoothing on daily median verified prices. Only variants with {forecast.minObservations}+ verified prices get a forecast.</div>
          </div>
          {forecast.variants.length > 1 && (
            <Select className="w-44" value={v.variantId} onChange={(e) => setVariantId(Number(e.target.value))}>
              {forecast.variants.map((x) => <option key={x.variantId} value={x.variantId}>{x.label}</option>)}
            </Select>
          )}
        </div>
        {!v.eligible ? (
          <Notice tone="warning" icon={CircleHelp}>{v.reason ?? `Not enough data (${v.observations} verified prices).`}</Notice>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-4">
              <Cell label="Outlook"><ForecastBadge variant={v} /></Cell>
              <Cell label="Today (median)">{taka(v.currentPrice)}</Cell>
              <Cell label={`In ${forecast.horizonDays} days`}>{taka(v.predictedPrice)} <span className="text-xs font-normal text-muted-foreground">({v.expectedChangePct! > 0 ? '+' : ''}{v.expectedChangePct}%)</span></Cell>
              <Cell label="Backtest error (MAPE)">{v.mape === null || v.mape === undefined ? '—' : `${v.mape}%`}</Cell>
            </div>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="#f0f0f1" vertical={false} />
                  <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={fmtDay} tick={{ fontSize: 11, fill: '#71717a' }} tickLine={false} axisLine={{ stroke: '#e4e4e7' }} minTickGap={40} />
                  <YAxis domain={[Math.max(0, lo - pad), hi + pad]} tickFormatter={(x) => taka(Math.round(x))} tick={{ fontSize: 11, fill: '#71717a' }} tickLine={false} axisLine={false} width={72} tickCount={5} />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const row = payload[0].payload as { t: number; actual?: number; forecast?: number };
                      return (
                        <div className="rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-lg">
                          <div className="text-muted-foreground">{fmtDay(row.t)}</div>
                          <div className="tabular font-semibold">{taka(Math.round(row.actual ?? row.forecast ?? 0))}</div>
                          <div className="text-muted-foreground">{row.actual !== undefined ? 'Daily median, verified' : 'Forecast'}</div>
                        </div>
                      );
                    }}
                  />
                  <ReferenceLine x={history.length ? history[history.length - 1].t : undefined} stroke="#a1a1aa" strokeDasharray="3 3" label={{ value: 'Today', position: 'insideTopLeft', fontSize: 10, fill: '#71717a' }} />
                  <Line dataKey="actual" name="Verified" stroke="var(--color-series-1)" strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
                  <Line dataKey="forecast" name="Forecast" stroke="var(--color-series-1)" strokeWidth={2} strokeDasharray="5 4" dot={false} connectNulls isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap gap-x-4 text-xs text-zinc-600">
              <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-3 rounded-full" style={{ background: 'var(--color-series-1)' }} /> Daily median of verified prices (30 days)</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-3 border-t-2 border-dashed" style={{ borderColor: 'var(--color-series-1)' }} /> Forecast</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Based on {v.observations} verified prices. “Stable” means the expected change is within ±2%. The error is measured by hiding the last 14 days and predicting them. Refreshed daily at 02:30 ({v.engine === 'ml' ? 'Python service' : 'TypeScript fallback'}, {fmtDateTime(v.generatedAt)}).
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function Cell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="bg-surface p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="tabular mt-1 text-base font-semibold tracking-tight">{children}</div>
    </div>
  );
}

// ---------- P2: online vs in-store ----------

export function ChannelGapPanel({ slug }: { slug: string }) {
  const [data, setData] = useState<any>(null);
  const [variantId, setVariantId] = useState<number | null>(null);
  useEffect(() => {
    api(`/api/products/${slug}/channel-gap`).then(({ ok, data }) => setData(ok ? data : null));
  }, [slug]);
  if (!data) return <Card><CardContent className="text-sm text-muted-foreground">Loading…</CardContent></Card>;
  const v = data.variants.find((x: any) => x.variantId === variantId) ?? data.variants[0];
  return (
    <Card>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-auto">
            <div className="text-[13px] font-semibold">Online vs in-store, by region</div>
            <div className="max-w-xl text-xs text-muted-foreground">{data.method}</div>
          </div>
          {data.variants.length > 1 && (
            <Select className="w-44" value={v?.variantId} onChange={(e) => setVariantId(Number(e.target.value))}>
              {data.variants.map((x: any) => <option key={x.variantId} value={x.variantId}>{x.label}</option>)}
            </Select>
          )}
        </div>
        {!v || v.stores.length === 0 ? (
          <EmptyState icon={Store} title="No verified prices in the last 30 days" />
        ) : (
          <>
            <div className="text-[13px]">
              Online median (delivery included): <span className="tabular font-semibold">{taka(v.onlineMedian)}</span>
              <span className="text-muted-foreground"> from {v.onlinePoints} online store{v.onlinePoints === 1 ? '' : 's'}</span>
            </div>
            <div className="overflow-hidden rounded-lg border border-border">
              <Table>
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>Region</TH>
                    <TH className="text-right">In-store median</TH>
                    <TH className="text-right">Online median</TH>
                    <TH className="text-right">Gap</TH>
                    <TH>Cheaper</TH>
                  </TR>
                </THead>
                <TBody className="tabular text-[13px]">
                  {v.regions.length === 0 && (
                    <TR><TD colSpan={5} className="text-center text-muted-foreground">No in-store prices for this variant.</TD></TR>
                  )}
                  {v.regions.map((r: any) => (
                    <TR key={r.region}>
                      <TD>{r.region} <span className="text-xs text-muted-foreground">({r.inStorePoints} shop{r.inStorePoints === 1 ? '' : 's'})</span></TD>
                      <TD className="text-right">{taka(r.inStoreMedian)}</TD>
                      <TD className="text-right">{taka(r.onlineMedian)}</TD>
                      <TD className={cn('text-right font-medium', r.gap > 0 && 'text-emerald-700', r.gap < 0 && 'text-red-600')}>
                        {r.gap === null ? '—' : `${r.gap > 0 ? '+' : ''}${taka(r.gap)} (${r.gapPct}%)`}
                      </TD>
                      <TD>{r.cheaper ? <Badge tone={r.cheaper === 'online' ? 'info' : r.cheaper === 'same' ? 'neutral' : 'success'}>{r.cheaper === 'online' ? 'Online' : r.cheaper === 'same' ? 'Same' : 'In store'}</Badge> : '—'}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
            <details className="text-[13px]">
              <summary className="cursor-pointer text-muted-foreground">Store prices used ({v.stores.length})</summary>
              <div className="mt-2 overflow-hidden rounded-lg border border-border">
                <Table>
                  <THead>
                    <TR className="hover:bg-transparent">
                      <TH>Store</TH>
                      <TH>Region</TH>
                      <TH className="text-right">Shelf</TH>
                      <TH className="text-right">Delivery</TH>
                      <TH className="text-right">You pay</TH>
                    </TR>
                  </THead>
                  <TBody className="tabular">
                    {v.stores.map((s: any) => (
                      <TR key={s.store}>
                        <TD>{s.store} <span className="text-xs capitalize text-muted-foreground">{s.channel}</span></TD>
                        <TD>{s.region}</TD>
                        <TD className="text-right">{taka(s.shelfPrice)}</TD>
                        <TD className="text-right">{s.deliveryFee ? taka(s.deliveryFee) : '—'}</TD>
                        <TD className="text-right font-medium">{taka(s.effectivePrice)}</TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </div>
            </details>
          </>
        )}
      </CardContent>
    </Card>
  );
}

// ---------- P8: "Why verified?" ----------

export function ProvenanceDialog({ listingId, onClose }: { listingId: number | null; onClose: () => void }) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!listingId) return;
    setData(null);
    setError('');
    api(`/api/listings/${listingId}/provenance`).then(({ ok, data, error }) => (ok ? setData(data) : setError(error)));
  }, [listingId]);
  const rel = data?.sourceReliability;
  return (
    <Dialog open={!!listingId} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Route className="size-4" /> Why is this price verified?</DialogTitle>
          <DialogDescription>
            {data ? `${data.listing.product} ${data.listing.variant} at ${data.listing.store}` : 'The full path from the first report to the verified price.'}
          </DialogDescription>
        </DialogHeader>
        {error && <Notice tone="danger">{error}</Notice>}
        {!data && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
        {data && (
          <div className="max-h-[65vh] space-y-4 overflow-y-auto pr-1">
            <div className="flex flex-wrap items-center gap-2 text-[13px]">
              <span className="tabular text-lg font-semibold">{taka(data.observation.price)}</span>
              <Badge tone={data.verified ? 'success' : 'outline'}>{data.verified ? 'Verified' : 'Unverified'}</Badge>
              <Badge tone="outline">{data.observation.sourceLabel}</Badge>
              {!data.listing.storeActive && <Badge tone="warning">Store deactivated</Badge>}
            </div>

            <ol className="relative ml-2 space-y-3 border-l border-border pl-5">
              {data.steps.map((s: any, i: number) => (
                <li key={i} className="relative">
                  <span className="absolute -left-[25.5px] top-1 size-2.5 rounded-full bg-zinc-900 ring-2 ring-white" />
                  <div className="text-[13px] font-medium">{s.title}</div>
                  <div className="text-xs text-muted-foreground">{fmtDateTime(s.at)}</div>
                  {s.detail && <div className="mt-0.5 text-[13px] text-zinc-700">{s.detail}</div>}
                </li>
              ))}
            </ol>

            {data.votes?.length > 0 && (
              <div>
                <div className="mb-1.5 text-[13px] font-semibold">Community votes</div>
                <div className="overflow-hidden rounded-lg border border-border">
                  <Table>
                    <THead>
                      <TR className="hover:bg-transparent"><TH>When</TH><TH>Vote</TH><TH>Voter level</TH><TH className="text-right">Weight</TH></TR>
                    </THead>
                    <TBody className="text-[13px]">
                      {data.votes.map((v: any, i: number) => (
                        <TR key={i}>
                          <TD>{fmtDateTime(v.at)}</TD>
                          <TD><Badge tone={v.decision === 'confirm' ? 'success' : 'danger'}>{v.decision}</Badge></TD>
                          <TD>{v.voterLevel}</TD>
                          <TD className="tabular text-right">{Number(v.weight).toFixed(2)}</TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">A price is verified when the weights of confirmations reach {data.rules.verificationThreshold} with no open dispute. Voters are shown by trust level only.</p>
              </div>
            )}

            {rel && (
              <div className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/50 px-3.5 py-2.5 text-[13px]">
                <Store className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div>
                  <span className="font-medium">Source reliability: {rel.store}</span>{' '}
                  <Badge tone={rel.level === 'High' ? 'success' : rel.level === 'Medium' ? 'warning' : 'danger'}>{rel.level} · {rel.score}</Badge>
                  <div className="text-xs text-muted-foreground">{rel.confirmed} confirmed vs {rel.unconfirmed} unconfirmed or rejected prices from this store (score = (confirmed + 1) / (total + 2)).</div>
                </div>
              </div>
            )}

            {data.audit?.length > 0 && (
              <div>
                <div className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold"><Fingerprint className="size-4" /> Audit trail</div>
                <ul className="space-y-1 text-xs">
                  {data.audit.map((a: any, i: number) => (
                    <li key={i} className="flex gap-2">
                      <span className="tabular shrink-0 text-muted-foreground">{fmtDateTime(a.at)}</span>
                      <span className="min-w-0 flex-1">{a.summary}</span>
                      <code className="shrink-0 text-muted-foreground">{a.hash}</code>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><ShieldCheck className="size-3.5" /> Audit entries are append-only and hash-chained; they cannot be edited or deleted in the app.</p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
