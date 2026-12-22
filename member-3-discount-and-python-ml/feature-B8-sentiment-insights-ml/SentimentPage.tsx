import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Quote, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/form';
import { Notice, PageHeader } from '@/components/ui/misc';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { Segmented } from '@/components/ui/tabs';
import { axisTick, ChartTooltip, fmtDate, gridStroke, KpiCard, Legend, LoadError, num, SENTIMENT_COLORS, Suppressed, useApi, type BrandPageProps } from './shared';

type Mix = { positive: number; neutral: number; negative: number };
const share = (s: Mix, k: keyof Mix) => {
  const total = s.positive + s.neutral + s.negative;
  return total ? Math.round((s[k] / total) * 100) : 0;
};

/** A thin 100% bar: green positive, grey neutral, red negative. */
function MixBar({ mix }: { mix: Mix }) {
  return (
    <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
      {(['positive', 'neutral', 'negative'] as const).map((k) => (
        <div key={k} style={{ width: `${share(mix, k)}%`, background: SENTIMENT_COLORS[k] }} />
      ))}
    </div>
  );
}

/**
 * B8: sentiment of the brand's reviews and concerns (labels from the Python ML service,
 * keyword rules as a fallback), monthly trend, themes and how customers talk about price.
 */
export function SentimentPage(_props: BrandPageProps) {
  const [months, setMonths] = useState<3 | 6 | 12>(6);
  const [productId, setProductId] = useState('');
  const { data, error } = useApi<any>(`/api/brand/sentiment?months=${months}${productId ? `&productId=${productId}` : ''}`);
  const [products, setProducts] = useState<any[]>([]);
  useEffect(() => {
    if (data && !productId && products.length === 0) setProducts(data.products);
  }, [data]);

  const totals: Mix | null = data?.totals.value ?? null;
  const net = totals ? share(totals, 'positive') - share(totals, 'negative') : null;

  return (
    <div>
      <PageHeader
        title="Sentiment & perception"
        description="What customers say about your products in reviews and concerns, grouped by month and theme."
        actions={
          <>
            <Select value={productId} onChange={(e) => setProductId(e.target.value)} className="w-60">
              <option value="">All products</option>
              {products.map((p) => <option key={p.productId} value={p.productId}>{p.productName}</option>)}
            </Select>
            <Segmented value={months} onChange={setMonths} options={[{ value: 3, label: '3 mo' }, { value: 6, label: '6 mo' }, { value: 12, label: '12 mo' }]} />
          </>
        }
      />
      <LoadError error={error} />

      {data && (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard label="Items analysed" value={num(data.totals.reviews + data.totals.concerns)} hint={`${data.totals.reviews} reviews · ${data.totals.concerns} concerns`} />
            <KpiCard label="Positive" value={totals ? `${share(totals, 'positive')}%` : <Suppressed />} hint={totals ? `${totals.positive} items` : undefined} />
            <KpiCard label="Negative" value={totals ? `${share(totals, 'negative')}%` : <Suppressed />} hint={totals ? `${totals.negative} items` : undefined} />
            <KpiCard label="Net sentiment" value={net === null ? '—' : `${net > 0 ? '+' : ''}${net}`} hint={`Labels: ${data.labelSources.ml} by ML model, ${data.labelSources.rules} by keyword rules`} />
          </div>

          <div className="mb-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
            <Card>
              <CardHeader>
                <CardTitle>Monthly trend</CardTitle>
                <CardDescription>Months with fewer than 5 customers are left empty.</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="h-64">
                  <ResponsiveContainer>
                    <BarChart data={data.trend} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                      <CartesianGrid stroke={gridStroke} vertical={false} />
                      <XAxis dataKey="month" tick={axisTick} tickLine={false} axisLine={{ stroke: '#e4e4e7' }} tickFormatter={(m) => new Date(`${m}-01`).toLocaleDateString('en-GB', { month: 'short' })} />
                      <YAxis tick={axisTick} tickLine={false} axisLine={false} width={32} allowDecimals={false} />
                      <Tooltip cursor={{ fill: '#f4f4f5' }} content={<ChartTooltip format={(v) => num(v)} />} />
                      <Bar dataKey="positive" name="Positive" stackId="s" fill={SENTIMENT_COLORS.positive} maxBarSize={44} />
                      <Bar dataKey="neutral" name="Neutral" stackId="s" fill={SENTIMENT_COLORS.neutral} maxBarSize={44} />
                      <Bar dataKey="negative" name="Negative" stackId="s" fill={SENTIMENT_COLORS.negative} radius={[4, 4, 0, 0]} maxBarSize={44} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <Legend items={[{ label: 'Positive', color: SENTIMENT_COLORS.positive }, { label: 'Neutral', color: SENTIMENT_COLORS.neutral }, { label: 'Negative', color: SENTIMENT_COLORS.negative }]} />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Themes</CardTitle>
                <CardDescription>Topics found in the text and how people feel about each.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {data.themes.map((t: any) => (
                  <div key={t.theme} className="space-y-1">
                    <div className="flex items-center justify-between text-[13px]">
                      <span className="font-medium capitalize">{t.theme}</span>
                      <span className="tabular text-xs text-muted-foreground">{t.mentions} mentions</span>
                    </div>
                    {t.suppressed ? <Suppressed /> : <MixBar mix={t.sentiment} />}
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Price perception</CardTitle>
                <CardDescription>
                  {data.pricePerception.suppressed ? 'Too few customers mention price.' : `${data.pricePerception.mentions} items mention price: ${share(data.pricePerception.sentiment, 'positive')}% positive, ${share(data.pricePerception.sentiment, 'negative')}% negative.`}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {!data.pricePerception.suppressed && <MixBar mix={data.pricePerception.sentiment} />}
                {(data.pricePerception.quotes ?? []).slice(0, 6).map((q: any, i: number) => (
                  <div key={i} className="flex gap-2.5 rounded-lg border border-border px-3 py-2">
                    <Quote className="mt-0.5 size-3.5 shrink-0 text-zinc-400" />
                    <div className="min-w-0">
                      <p className="text-[13px]">{q.text}</p>
                      <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Badge tone={q.sentiment === 'positive' ? 'success' : q.sentiment === 'negative' ? 'danger' : 'outline'}>{q.sentiment}</Badge>
                        {q.productName} · {q.kind} · {fmtDate(q.date)}
                      </div>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>By product</CardTitle>
              </CardHeader>
              <CardContent className="px-2 pb-2">
                <Table>
                  <THead>
                    <TR>
                      <TH>Product</TH>
                      <TH className="text-right">Items</TH>
                      <TH className="w-40">Mix</TH>
                      <TH className="text-right">Positive</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {data.products.map((p: any) => (
                      <TR key={p.productId}>
                        <TD className="text-[13px]">{p.productName}</TD>
                        <TD className="tabular text-right">{p.items}</TD>
                        <TD>{p.suppressed ? <Suppressed /> : <MixBar mix={p.sentiment} />}</TD>
                        <TD className="tabular text-right">{p.suppressed ? '—' : `${share(p.sentiment, 'positive')}%`}</TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </CardContent>
            </Card>
          </div>
          <Notice icon={ShieldCheck} className="mt-4">{data.privacyNote}</Notice>
        </>
      )}
    </div>
  );
}
