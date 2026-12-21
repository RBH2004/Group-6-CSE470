import { useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Input, Select } from '@/components/ui/form';
import { Notice, PageHeader } from '@/components/ui/misc';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { axisTick, Change, ChartTooltip, downloadCsv, fmtWeek, gridStroke, KpiCard, Legend, LoadError, num, SERIES, Suppressed, useApi, type BrandPageProps } from './shared';

/**
 * B5: category price movement and demand signals (searches, product views, watchlist adds, alerts).
 * Only aggregates are shown, and any number covering fewer than 5 customers is hidden.
 */
export function TrendsPage({ flash }: BrandPageProps) {
  const [filters, setFilters] = useState({ from: '', to: '', region: '', category: '' });
  const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
  const { data, error } = useApi<any>(`/api/brand/trends?${qs}`);
  const set = (k: keyof typeof filters) => (e: { target: { value: string } }) => setFilters({ ...filters, [k]: e.target.value });

  const exportCsv = async () => {
    const ok = await downloadCsv(`/api/brand/trends/export.csv?${qs}`, `market-trends-${data?.filters.from}-to-${data?.filters.to}.csv`, flash);
    if (ok) flash('success', 'Export downloaded. It counts towards your plan’s monthly exports.');
  };

  return (
    <div>
      <PageHeader
        title="Market trends & demand"
        description="How prices and shopper interest move by category. Built from verified prices and anonymous activity on BrandTruth."
        actions={<Button variant="outline" size="sm" onClick={exportCsv}><Download /> Export CSV</Button>}
      />
      <LoadError error={error} />

      <Card className="mb-6">
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="From"><Input type="date" value={filters.from || data?.filters.from || ''} onChange={set('from')} /></Field>
          <Field label="To"><Input type="date" value={filters.to || data?.filters.to || ''} onChange={set('to')} /></Field>
          <Field label="Region">
            <Select value={filters.region} onChange={set('region')}>
              <option value="">All regions</option>
              {(data?.options.regions ?? []).map((r: string) => <option key={r}>{r}</option>)}
            </Select>
          </Field>
          <Field label="Category">
            <Select value={filters.category} onChange={set('category')}>
              <option value="">All categories</option>
              {(data?.options.categories ?? []).map((c: string) => <option key={c}>{c}</option>)}
            </Select>
          </Field>
        </CardContent>
      </Card>

      {data && (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <KpiCard label="Searches" value={data.totals.searches === null ? <Suppressed /> : num(data.totals.searches)} />
            <KpiCard label="Product views" value={data.totals.productViews === null ? <Suppressed /> : num(data.totals.productViews)} />
            <KpiCard label="Watchlist adds" value={data.totals.watchlistAdds === null ? <Suppressed /> : num(data.totals.watchlistAdds)} />
            <KpiCard label="Price alerts fired" value={data.totals.alertTriggers === null ? <Suppressed /> : num(data.totals.alertTriggers)} />
            <KpiCard label="Distinct customers" value={num(data.totals.customers)} hint="anonymous" />
          </div>

          <div className="mb-6 grid gap-6 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Weekly demand</CardTitle>
                <CardDescription>Gaps are weeks hidden because fewer than 5 customers were active.</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="h-60">
                  <ResponsiveContainer>
                    <LineChart data={data.weekly} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                      <CartesianGrid stroke={gridStroke} vertical={false} />
                      <XAxis dataKey="weekStart" tickFormatter={fmtWeek} tick={axisTick} tickLine={false} axisLine={{ stroke: '#e4e4e7' }} minTickGap={30} />
                      <YAxis tick={axisTick} tickLine={false} axisLine={false} width={44} />
                      <Tooltip content={<ChartTooltip format={(v) => num(v)} />} />
                      <Line dataKey="productViews" name="Product views" stroke={SERIES[0]} strokeWidth={2} dot={false} isAnimationActive={false} />
                      <Line dataKey="searches" name="Searches" stroke={SERIES[1]} strokeWidth={2} dot={false} isAnimationActive={false} />
                      <Line dataKey="watchlistAdds" name="Watchlist adds" stroke={SERIES[2]} strokeWidth={2} dot={false} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                <Legend items={[{ label: 'Product views', color: SERIES[0] }, { label: 'Searches', color: SERIES[1] }, { label: 'Watchlist adds', color: SERIES[2] }]} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Price index</CardTitle>
                <CardDescription>Average verified price each week, relative to the first week (= 100).</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="h-60">
                  <ResponsiveContainer>
                    <LineChart data={data.weekly} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                      <CartesianGrid stroke={gridStroke} vertical={false} />
                      <XAxis dataKey="weekStart" tickFormatter={fmtWeek} tick={axisTick} tickLine={false} axisLine={{ stroke: '#e4e4e7' }} minTickGap={30} />
                      <YAxis tick={axisTick} tickLine={false} axisLine={false} width={44} domain={[(min: number) => Math.floor(Math.min(min, 100) - 3), (max: number) => Math.ceil(Math.max(max, 100) + 3)]} allowDecimals={false} />
                      <Tooltip content={<ChartTooltip />} />
                      <Line dataKey="priceIndex" name="Price index" stroke="#18181b" strokeWidth={2} dot={false} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>By category</CardTitle>
              <CardDescription>Price change compares the average verified price at the start and end of the period, variant by variant.</CardDescription>
            </CardHeader>
            <CardContent className="px-2 pb-2">
              <Table>
                <THead>
                  <TR>
                    <TH>Category</TH>
                    <TH className="text-right">Price change</TH>
                    <TH className="text-right">Searches</TH>
                    <TH className="text-right">Views</TH>
                    <TH className="text-right">Watchlist adds</TH>
                    <TH className="text-right">Alerts</TH>
                    <TH className="text-right">Customers</TH>
                  </TR>
                </THead>
                <TBody>
                  {data.categories.map((c: any) => (
                    <TR key={c.categoryId}>
                      <TD className="text-[13px] font-medium">{c.category}</TD>
                      <TD className="text-right"><Change value={c.priceChangePercent} goodWhen="none" /></TD>
                      {c.suppressed ? (
                        <TD colSpan={5} className="text-right"><Suppressed /></TD>
                      ) : (
                        <>
                          <TD className="tabular text-right">{num(c.searches)}</TD>
                          <TD className="tabular text-right">{num(c.productViews)}</TD>
                          <TD className="tabular text-right">{num(c.watchlistAdds)}</TD>
                          <TD className="tabular text-right">{num(c.alertTriggers)}</TD>
                          <TD className="tabular text-right text-muted-foreground">{num(c.customers)}</TD>
                        </>
                      )}
                    </TR>
                  ))}
                </TBody>
              </Table>
            </CardContent>
          </Card>
          <Notice icon={ShieldCheck} className="mt-4">{data.privacyNote} Customers are counted by a one-way hash; no names or emails are used.</Notice>
        </>
      )}
    </div>
  );
}
