import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Plus, Scale, Sparkles, Trash2 } from 'lucide-react';
import { api, jsonBody, taka } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/form';
import { EmptyState, Notice, PageHeader, Progress } from '@/components/ui/misc';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { Segmented } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { axisTick, ChartTooltip, fmtWeek, gridStroke, isBrandAdmin, KpiCard, Legend, LoadError, ReadOnlyNotice, SERIES, useApi, type BrandPageProps } from './shared';

/** 100 = same price as competitors; above 100 = you are more expensive. */
const indexTone = (i: number | null) => (i === null ? 'outline' : i > 105 ? 'warning' : i < 95 ? 'info' : 'neutral');

/** B3: price index (own ÷ competitor average × 100) per channel, with the gap over time. */
export function CompetitorsPage({ me, flash }: BrandPageProps) {
  const overview = useApi<any>('/api/brand/benchmark');
  const [productId, setProductId] = useState<number | null>(null);
  const [days, setDays] = useState<30 | 90 | 180>(90);
  const [detail, setDetail] = useState<any | null>(null);
  const [suggestions, setSuggestions] = useState<any | null>(null);
  const [manual, setManual] = useState('');
  const admin = isBrandAdmin(me);

  useEffect(() => {
    if (!productId && overview.data?.products?.length) {
      setProductId((overview.data.products.find((p: any) => p.competitors.length) ?? overview.data.products[0]).id);
    }
  }, [overview.data]);

  const loadDetail = async () => {
    if (!productId) return;
    const [d, s] = await Promise.all([api(`/api/brand/benchmark/products/${productId}?days=${days}`), api(`/api/brand/benchmark/products/${productId}/suggestions`)]);
    setDetail(d.ok ? d.data : null);
    setSuggestions(s.ok ? s.data : null);
  };
  useEffect(() => {
    loadDetail();
  }, [productId, days]);

  const track = async (competitorProductId: number, source: 'auto' | 'manual') => {
    const { ok, error } = await api('/api/brand/benchmark/competitors', jsonBody('POST', { ownProductId: productId, competitorProductId, source }));
    flash(ok ? 'success' : 'danger', ok ? 'Competitor added.' : error);
    if (ok) {
      setManual('');
      overview.reload();
      loadDetail();
    }
  };
  const untrack = async (trackId: number) => {
    const { ok, error } = await api(`/api/brand/benchmark/competitors/${trackId}`, { method: 'DELETE' });
    flash(ok ? 'success' : 'danger', ok ? 'Competitor removed.' : error);
    if (ok) {
      overview.reload();
      loadDetail();
    }
  };

  const usage = overview.data?.usage;
  const current = overview.data?.products.find((p: any) => p.id === productId);
  const full = usage && usage.tracked >= usage.limit;

  return (
    <div>
      <PageHeader
        title="Competitor benchmarking"
        description="Price index = your average verified price ÷ the competitors' average × 100. Above 100 means you are more expensive."
        actions={
          usage && (
            <div className="w-56">
              <div className="mb-1 flex justify-between text-xs text-muted-foreground">
                <span>Competitors tracked ({usage.plan})</span>
                <span className="tabular">{usage.tracked} / {usage.limit}</span>
              </div>
              <Progress value={(usage.tracked / usage.limit) * 100} />
            </div>
          )
        }
      />
      <ReadOnlyNotice me={me} what="benchmarks" />
      <LoadError error={overview.error} />

      <div className="grid gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
        <Card className="h-fit">
          <CardContent className="max-h-[70vh] space-y-0.5 overflow-y-auto p-2">
            {(overview.data?.products ?? []).map((p: any) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setProductId(p.id)}
                className={cn('flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left', p.id === productId ? 'bg-muted' : 'hover:bg-zinc-100/70')}
              >
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-medium">{p.name}</span>
                  <span className="block text-xs text-muted-foreground">{p.competitors.length} competitor(s)</span>
                </span>
                <Badge tone={indexTone(p.index)} className="tabular">{p.index ?? '—'}</Badge>
              </button>
            ))}
          </CardContent>
        </Card>

        <div className="min-w-0 space-y-6">
          {current && detail && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-semibold tracking-tight">{current.name}</h2>
                <Segmented value={days} onChange={setDays} options={[{ value: 30, label: '30 days' }, { value: 90, label: '90 days' }, { value: 180, label: '180 days' }]} />
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <KpiCard label="Price index" value={detail.overall.index ?? '—'} hint={detail.overall.index === null ? 'Add a competitor with verified prices' : detail.overall.index > 100 ? 'You are more expensive' : 'You are cheaper or equal'} />
                <KpiCard label="Your average price" value={taka(detail.overall.own)} hint={`per ${detail.product.unitLabel}`} />
                <KpiCard label="Competitor average" value={taka(detail.overall.competitorAverage)} />
              </div>

              {detail.competitors.length === 0 ? (
                <Card>
                  <EmptyState icon={Scale} title="No competitors tracked for this product" description="Pick one of the suggestions below." />
                </Card>
              ) : (
                <div className="grid gap-6 xl:grid-cols-2">
                  <Card>
                    <CardHeader>
                      <CardTitle>Index by channel</CardTitle>
                      <CardDescription>The dashed line is price parity (100).</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="h-56">
                        <ResponsiveContainer>
                          <BarChart data={detail.perChannel.filter((c: any) => c.index !== null)} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                            <CartesianGrid stroke={gridStroke} vertical={false} />
                            <XAxis dataKey="channel" tick={axisTick} tickLine={false} axisLine={{ stroke: '#e4e4e7' }} />
                            <YAxis tick={axisTick} tickLine={false} axisLine={false} width={40} domain={[0, (max: number) => Math.max(120, Math.ceil(max / 10) * 10)]} />
                            <Tooltip cursor={{ fill: '#f4f4f5' }} content={<ChartTooltip />} />
                            <ReferenceLine y={100} stroke="#71717a" strokeDasharray="4 4" />
                            <Bar dataKey="index" name="Index" radius={[4, 4, 0, 0]} maxBarSize={56}>
                              {detail.perChannel.filter((c: any) => c.index !== null).map((c: any) => <Cell key={c.channel} fill={c.index > 100 ? SERIES[1] : SERIES[0]} />)}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                      <Legend items={[{ label: 'Cheaper than competitors', color: SERIES[0] }, { label: 'More expensive', color: SERIES[1] }]} />
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle>Price gap over time</CardTitle>
                      <CardDescription>Weekly average verified price, yours vs the competitors.</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="h-56">
                        <ResponsiveContainer>
                          <LineChart data={detail.series} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                            <CartesianGrid stroke={gridStroke} vertical={false} />
                            <XAxis dataKey="weekStart" tickFormatter={fmtWeek} tick={axisTick} tickLine={false} axisLine={{ stroke: '#e4e4e7' }} minTickGap={30} />
                            <YAxis tick={axisTick} tickLine={false} axisLine={false} width={56} domain={['auto', 'auto']} tickFormatter={(v) => `৳${Math.round(v / 1000)}k`} />
                            <Tooltip content={<ChartTooltip format={(v) => taka(Math.round(v))} />} />
                            <Line dataKey="own" name="You" stroke={SERIES[0]} strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
                            <Line dataKey="competitors" name="Competitors" stroke={SERIES[1]} strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                      <Legend items={[{ label: 'You', color: SERIES[0] }, { label: 'Competitor average', color: SERIES[1] }]} />
                    </CardContent>
                  </Card>
                </div>
              )}

              <Card>
                <CardHeader>
                  <CardTitle>Tracked competitors</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {detail.competitors.length > 0 && (
                    <Table>
                      <THead>
                        <TR>
                          <TH>Product</TH>
                          <TH className="text-right">Average price</TH>
                          <TH className="text-right">Your gap</TH>
                          <TH>Added by</TH>
                          {admin && <TH />}
                        </TR>
                      </THead>
                      <TBody>
                        {detail.competitors.map((c: any) => {
                          const t = current.competitors.find((x: any) => x.productId === c.productId);
                          return (
                            <TR key={c.productId}>
                              <TD className="text-[13px]">{c.name} <span className="text-muted-foreground">· {c.brand}</span></TD>
                              <TD className="tabular text-right">{taka(c.price)}</TD>
                              <TD className="tabular text-right">{c.gapPercent === null ? '—' : `${c.gapPercent > 0 ? '+' : ''}${c.gapPercent}%`}</TD>
                              <TD><Badge tone="outline">{t?.source === 'auto' ? 'Suggestion' : 'Manual'}</Badge></TD>
                              {admin && <TD className="text-right">{t && <Button variant="ghost" size="xs" onClick={() => untrack(t.trackId)}><Trash2 /> Remove</Button>}</TD>}
                            </TR>
                          );
                        })}
                      </TBody>
                    </Table>
                  )}
                  {admin && full && <Notice tone="warning">Your plan's competitor limit is reached. Remove one, or upgrade in Plan & billing.</Notice>}
                  {admin && suggestions && (
                    <div className="space-y-3">
                      <div className="flex items-center gap-1.5 text-[13px] font-semibold"><Sparkles className="size-4" /> Suggested equivalents (same category and size, closest price)</div>
                      <div className="grid gap-2 md:grid-cols-2">
                        {suggestions.suggestions.filter((s: any) => !current.competitors.some((c: any) => c.productId === s.productId)).map((s: any) => (
                          <div key={s.productId} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2">
                            <div className="min-w-0">
                              <div className="truncate text-[13px] font-medium">{s.name}</div>
                              <div className="text-xs text-muted-foreground">{s.brand} · {taka(s.price)} · {s.similarity}% match</div>
                            </div>
                            <Button size="xs" variant="outline" disabled={full} onClick={() => track(s.productId, 'auto')}><Plus /> Track</Button>
                          </div>
                        ))}
                      </div>
                      <div className="flex gap-2">
                        <Select value={manual} onChange={(e) => setManual(e.target.value)} className="max-w-sm flex-1">
                          <option value="">Or pick any product in this category…</option>
                          {suggestions.others.map((o: any) => <option key={o.productId} value={o.productId}>{o.name} ({o.brand})</option>)}
                        </Select>
                        <Button variant="outline" disabled={!manual || full} onClick={() => track(Number(manual), 'manual')}><Plus /> Track</Button>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
