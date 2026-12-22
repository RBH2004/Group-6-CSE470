import { useState, type FormEvent } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, BarChart3, CircleCheck, Megaphone, SearchCheck } from 'lucide-react';
import { api, jsonBody, taka } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/form';
import { EmptyState, Notice, PageHeader } from '@/components/ui/misc';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { axisTick, Change, ChartTooltip, fmtDate, gridStroke, isBrandAdmin, Legend, LoadError, num, ReadOnlyNotice, SERIES, useApi, type BrandPageProps } from './shared';

const verdictTone = { Genuine: 'success', Inflated: 'danger', 'Insufficient data': 'outline' } as const;
const statusTone = { Running: 'info', Upcoming: 'neutral', Ended: 'outline' } as const;
const today = () => new Date().toISOString().slice(0, 10);
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);

const METRICS: Array<{ key: string; label: string; money?: boolean; goodWhen: 'up' | 'down' | 'none' }> = [
  { key: 'averagePrice', label: 'Average verified price', money: true, goodWhen: 'none' },
  { key: 'productViews', label: 'Product views', goodWhen: 'up' },
  { key: 'watchlistAdds', label: 'Watchlist adds', goodWhen: 'up' },
  { key: 'demandPerDay', label: 'Demand signals per day', goodWhen: 'up' },
  { key: 'reviews', label: 'Reviews', goodWhen: 'up' },
  { key: 'positiveShare', label: 'Positive reviews (%)', goodWhen: 'up' },
  { key: 'averageRating', label: 'Average rating', goodWhen: 'up' },
  { key: 'concerns', label: 'Concerns raised', goodWhen: 'down' },
];

/**
 * B7: plan a promotion with the same honesty rule shoppers see (C3), and measure it
 * before, during and after (windows of equal length).
 */
export function PromotionsPage({ me, flash }: BrandPageProps) {
  const promotions = useApi<any[]>('/api/brand/promotions');
  const listings = useApi<any[]>('/api/brand/promotions/listings');
  const admin = isBrandAdmin(me);
  const [form, setForm] = useState({ listingId: '', title: '', claimedOriginalPrice: '', promoPrice: '', startsAt: today(), endsAt: inDays(7) });
  const [check, setCheck] = useState<any | null>(null);
  const [confirm, setConfirm] = useState<any | null>(null);
  const [report, setReport] = useState<any | null>(null);

  const payload = (ack = false) => ({
    listingId: Number(form.listingId),
    title: form.title,
    claimedOriginalPrice: Number(form.claimedOriginalPrice),
    promoPrice: Number(form.promoPrice),
    startsAt: form.startsAt,
    endsAt: form.endsAt,
    acknowledgeWarning: ack || undefined,
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => {
    setForm({ ...form, [k]: e.target.value });
    setCheck(null);
  };

  const precheck = async () => {
    const { title: _t, acknowledgeWarning: _a, ...body } = payload();
    const { ok, data, error } = await api('/api/brand/promotions/precheck', jsonBody('POST', body));
    if (ok) setCheck(data);
    else flash('danger', error);
  };
  const save = async (e?: FormEvent, ack = false) => {
    e?.preventDefault();
    const res = await fetch('/api/brand/promotions', { credentials: 'same-origin', ...jsonBody('POST', payload(ack)) });
    const data = await res.json().catch(() => ({}));
    if (res.status === 409 && data.requiresAcknowledgement) {
      setCheck(data.precheck);
      setConfirm(data);
      return;
    }
    if (!res.ok) return flash('danger', Array.isArray(data.message) ? data.message.join(' ') : data.message);
    flash('success', `Promotion saved (pre-check: ${data.verdict}).`);
    setConfirm(null);
    setCheck(null);
    setForm({ ...form, title: '', claimedOriginalPrice: '', promoPrice: '' });
    promotions.reload();
  };
  const openReport = async (id: number) => {
    const { ok, data, error } = await api(`/api/brand/promotions/${id}/report`);
    if (!ok) return flash('danger', error);
    setReport(data);
    setTimeout(() => document.getElementById('promotion-report')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  const selected = listings.data?.find((l) => String(l.listingId) === form.listingId);
  const discount = form.claimedOriginalPrice && form.promoPrice ? Math.round((1 - Number(form.promoPrice) / Number(form.claimedOriginalPrice)) * 1000) / 10 : null;

  return (
    <div>
      <PageHeader title="Promotions" description="Check a planned discount against verified prices before you publish it, then see how it performed before, during and after." />
      <ReadOnlyNotice me={me} what="promotions" />
      <LoadError error={promotions.error} />

      <div className="mb-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
        <Card>
          <CardHeader>
            <CardTitle>Plan a promotion</CardTitle>
            <CardDescription>Same rule as the shopper Discount checker: the “was” price must not be above the highest verified price of the last 30 days.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
              <Field label="Product and store" className="sm:col-span-2">
                <Select required value={form.listingId} onChange={set('listingId')}>
                  <option value="">Choose a listing…</option>
                  {(listings.data ?? []).map((l) => <option key={l.listingId} value={l.listingId}>{l.label} — now {taka(l.currentPrice)}</option>)}
                </Select>
              </Field>
              <Field label="Title" className="sm:col-span-2"><Input required={admin} value={form.title} onChange={set('title')} placeholder="Year-end offer" /></Field>
              <Field label="Original (“was”) price ৳" hint={selected ? `Current price ${taka(selected.currentPrice)}` : undefined}>
                <Input required type="number" min={1} value={form.claimedOriginalPrice} onChange={set('claimedOriginalPrice')} />
              </Field>
              <Field label="Promotion price ৳" hint={discount !== null ? `${discount}% off` : undefined}>
                <Input required type="number" min={1} value={form.promoPrice} onChange={set('promoPrice')} />
              </Field>
              <Field label="Starts"><Input type="date" value={form.startsAt} onChange={set('startsAt')} /></Field>
              <Field label="Ends"><Input type="date" value={form.endsAt} onChange={set('endsAt')} /></Field>
              <div className="flex gap-2 sm:col-span-2">
                <Button type="button" variant="outline" disabled={!form.listingId || !form.claimedOriginalPrice || !form.promoPrice} onClick={precheck}><SearchCheck /> Check honesty</Button>
                {admin && <Button type="submit">Save promotion</Button>}
              </div>
            </form>
          </CardContent>
        </Card>

        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Pre-check result</CardTitle>
          </CardHeader>
          <CardContent>
            {!check ? (
              <EmptyState icon={SearchCheck} title="Not checked yet" description="Fill in the form and press Check honesty." className="py-6" />
            ) : (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <Badge tone={verdictTone[check.verdict as keyof typeof verdictTone]} className="text-xs">{check.verdict}</Badge>
                  <span className="text-[13px] text-muted-foreground">{check.claimedDiscountPercent}% claimed discount</span>
                </div>
                <Notice tone={check.verdict === 'Inflated' ? 'danger' : check.verdict === 'Genuine' ? 'success' : 'neutral'} icon={check.verdict === 'Inflated' ? AlertTriangle : CircleCheck}>
                  {check.message}
                </Notice>
                <dl className="grid grid-cols-2 gap-y-1 text-[13px]">
                  <dt className="text-muted-foreground">Highest verified (30 days)</dt>
                  <dd className="tabular text-right">{taka(check.highestVerifiedPrice)}</dd>
                  <dt className="text-muted-foreground">Verified prices used</dt>
                  <dd className="tabular text-right">{check.verifiedObservations}</dd>
                </dl>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Your promotions</CardTitle>
        </CardHeader>
        <CardContent className="px-2 pb-2">
          {(promotions.data ?? []).length === 0 ? (
            <EmptyState icon={Megaphone} title="No promotions yet" />
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>Promotion</TH>
                  <TH className="text-right">Was → now</TH>
                  <TH>Dates</TH>
                  <TH>Status</TH>
                  <TH>Pre-check</TH>
                  <TH />
                </TR>
              </THead>
              <TBody>
                {(promotions.data ?? []).map((p) => (
                  <TR key={p.id}>
                    <TD className="max-w-[340px] text-[13px]">
                      <div className="truncate font-medium">{p.title}</div>
                      <div className="truncate text-xs text-muted-foreground">{p.productName} · {p.variant} · {p.store}</div>
                    </TD>
                    <TD className="tabular whitespace-nowrap text-right text-[13px]"><span className="text-muted-foreground line-through">{taka(p.claimedOriginalPrice)}</span> {taka(p.promoPrice)}</TD>
                    <TD className="whitespace-nowrap text-[13px] text-muted-foreground">{fmtDate(p.startsAt)} – {fmtDate(p.endsAt)}</TD>
                    <TD><Badge tone={statusTone[p.status as keyof typeof statusTone] ?? 'neutral'}>{p.status}</Badge></TD>
                    <TD>
                      {p.precheckVerdict ? (
                        <span className="inline-flex items-center gap-1">
                          <Badge tone={verdictTone[p.precheckVerdict as keyof typeof verdictTone]}>{p.precheckVerdict}</Badge>
                          {p.warningAcknowledged && <span className="text-[11px] text-red-600" title="Saved after an honesty warning">warned</span>}
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">{p.loggedByBrand ? '—' : 'Not pre-checked'}</span>
                      )}
                    </TD>
                    <TD className="text-right">
                      {p.status !== 'Upcoming' && <Button variant="ghost" size="xs" onClick={() => openReport(p.id)}><BarChart3 /> Report</Button>}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {report && <PerformanceReport report={report} />}

      <Dialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>This discount looks inflated</DialogTitle>
            <DialogDescription>{confirm?.message}</DialogDescription>
          </DialogHeader>
          <Notice tone="warning" icon={AlertTriangle}>Shoppers using the Discount checker will see this promotion marked Inflated.</Notice>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(null)}>Go back and fix it</Button>
            <Button variant="destructive" onClick={() => save(undefined, true)}>Save anyway</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PerformanceReport({ report }: { report: any }) {
  const m = report.metrics;
  const chart = [
    { window: 'Before', views: m.before.productViews, demand: m.before.demandPerDay },
    { window: 'During', views: m.during.productViews, demand: m.during.demandPerDay },
    { window: 'After', views: m.after?.productViews ?? null, demand: m.after?.demandPerDay ?? null },
  ];
  const fmt = (v: number | null, money?: boolean) => (v === null || v === undefined ? '—' : money ? taka(Math.round(v)) : num(v, 1));
  return (
    <Card id="promotion-report" className="mt-6 scroll-mt-20">
      <CardHeader>
        <CardTitle>{report.promotion.title}</CardTitle>
        <CardDescription>
          Three windows of {report.windows.lengthDays} days each: before ({fmtDate(report.windows.before.from)}), during ({fmtDate(report.windows.during.from)}) and after ({fmtDate(report.windows.after.from)}).
          {!report.afterComplete && ' The after window is not over yet, so its numbers are partial.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Table>
          <THead>
            <TR>
              <TH>Metric</TH>
              <TH className="text-right">Before</TH>
              <TH className="text-right">During</TH>
              <TH className="text-right">Change</TH>
              <TH className="text-right">After</TH>
              <TH className="text-right">Change</TH>
            </TR>
          </THead>
          <TBody>
            {METRICS.map((row) => (
              <TR key={row.key}>
                <TD className="text-[13px]">{row.label}</TD>
                <TD className="tabular text-right">{fmt(m.before[row.key], row.money)}</TD>
                <TD className="tabular text-right font-medium">{fmt(m.during[row.key], row.money)}</TD>
                <TD className="text-right text-[13px]"><Change value={report.change.during[row.key]} goodWhen={row.goodWhen} /></TD>
                <TD className="tabular text-right">{fmt(m.after?.[row.key], row.money)}</TD>
                <TD className="text-right text-[13px]"><Change value={report.change.after?.[row.key]} goodWhen={row.goodWhen} /></TD>
              </TR>
            ))}
          </TBody>
        </Table>
        <div>
          <div className="h-56">
            <ResponsiveContainer>
              <BarChart data={chart} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid stroke={gridStroke} vertical={false} />
                <XAxis dataKey="window" tick={axisTick} tickLine={false} axisLine={{ stroke: '#e4e4e7' }} />
                <YAxis tick={axisTick} tickLine={false} axisLine={false} width={36} />
                <Tooltip cursor={{ fill: '#f4f4f5' }} content={<ChartTooltip />} />
                <Bar dataKey="views" name="Product views" fill={SERIES[0]} radius={[4, 4, 0, 0]} maxBarSize={36} />
                <Bar dataKey="demand" name="Demand per day" fill={SERIES[1]} radius={[4, 4, 0, 0]} maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <Legend items={[{ label: 'Product views', color: SERIES[0] }, { label: 'Demand signals per day', color: SERIES[1] }]} />
        </div>
      </CardContent>
    </Card>
  );
}
