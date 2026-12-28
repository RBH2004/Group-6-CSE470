import { useEffect, useState } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, Calculator } from 'lucide-react';
import { api, jsonBody, taka } from '@/api';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Input, Select } from '@/components/ui/form';
import { EmptyState, Notice, PageHeader } from '@/components/ui/misc';
import { Segmented } from '@/components/ui/tabs';
import { axisTick, Change, ChartTooltip, gridStroke, KpiCard, Legend, LoadError, num, SERIES, useApi, type BrandPageProps } from './shared';

const kTaka = (v: number) => (v >= 10000 ? `৳${Math.round(v / 1000)}k` : `৳${Math.round(v)}`);

/**
 * B9: what-if pricing. Fits a log-log regression (ln demand = a + e·ln price) on weekly history,
 * where e is the price elasticity, then predicts demand and revenue at a new price.
 */
export function SimulatorPage({ flash }: BrandPageProps) {
  const products = useApi<any[]>('/api/brand/simulator/products');
  const [productId, setProductId] = useState('');
  const [source, setSource] = useState<'signals' | 'sales'>('signals');
  const [price, setPrice] = useState('');
  const [result, setResult] = useState<any | null>(null);
  const [error, setError] = useState('');
  const product = products.data?.find((p) => String(p.id) === productId);

  useEffect(() => {
    if (!productId && products.data?.length) {
      const withSales = products.data.filter((p) => p.hasSales).sort((a, b) => a.id - b.id);
      const first = withSales[0] ?? products.data[0];
      setProductId(String(first.id));
      setPrice(String(Math.round(first.currentPrice * 0.9)));
    }
  }, [products.data]);

  useEffect(() => {
    if (!product || !price) return;
    if (source === 'sales' && !product.hasSales) setSource('signals');
    const timer = setTimeout(async () => {
      const { ok, data, error: err } = await api('/api/brand/simulator', jsonBody('POST', { productId: product.id, source: source === 'sales' && !product.hasSales ? 'signals' : source, newPrice: Number(price) }));
      if (ok) {
        setResult(data);
        setError('');
      } else {
        setResult(null);
        setError(err);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [productId, source, price]);

  const pickProduct = (id: string) => {
    setProductId(id);
    const p = products.data?.find((x) => String(x.id) === id);
    if (p) setPrice(String(Math.round(p.currentPrice * 0.9)));
  };

  const model = result?.model;
  const base = product?.currentPrice ?? 0;

  return (
    <div>
      <PageHeader title="What-if pricing simulator" description="Estimates how demand and revenue change at a new price, from your own price and demand history." />
      <LoadError error={products.error} />

      <Card className="mb-6">
        <CardContent className="grid items-end gap-4 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
          <Field label="Product">
            <Select value={productId} onChange={(e) => pickProduct(e.target.value)}>
              {(products.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name} · {p.variant}{p.hasSales ? '' : ' (no sales data)'}</option>)}
            </Select>
          </Field>
          <Field label="Demand data">
            <Segmented
              value={source}
              onChange={(v) => (v === 'sales' && !product?.hasSales ? flash('info', 'Upload orders in Gateway products to use real sales.') : setSource(v))}
              options={[{ value: 'signals', label: 'BrandTruth demand signals' }, { value: 'sales', label: 'Your uploaded sales' }]}
            />
          </Field>
          <Field label={`New price (now ${taka(base)})`}>
            <div className="flex items-center gap-3">
              <input type="range" min={Math.round(base * 0.6)} max={Math.round(base * 1.4)} step={Math.max(1, Math.round(base / 200))} value={price || 0} onChange={(e) => setPrice(e.target.value)} className="flex-1 accent-zinc-900" />
              <Input type="number" min={1} value={price} onChange={(e) => setPrice(e.target.value)} className="w-28" />
            </div>
          </Field>
        </CardContent>
      </Card>

      {error && <Notice tone="danger" className="mb-4">{error}</Notice>}
      {!result && !error && <Card><EmptyState icon={Calculator} title="Choose a product and a price" /></Card>}

      {result && (
        <>
          {model.warning && <Notice tone="warning" icon={AlertTriangle} className="mb-4">{model.warning}</Notice>}
          {!model.warning && model.r2 < 0.2 && (
            <Notice tone="warning" icon={AlertTriangle} className="mb-4">
              The fit is weak (R² {model.r2}): price explains little of the change in demand for this product, so treat the prediction as a rough guide.
            </Notice>
          )}
          <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard label="Price elasticity" value={model.elasticity} hint={model.interpretation} />
            <KpiCard label="Model fit" value={`R² ${model.r2}`} hint={`${model.points} weekly data points`} />
            <KpiCard
              label={`Predicted demand (${result.unit})`}
              value={<span className="flex items-baseline gap-2">{num(result.scenario.demand, 1)} <span className="text-sm"><Change value={result.scenario.demandChangePercent} /></span></span>}
              hint={`now ${num(result.current.demand, 1)}`}
            />
            <KpiCard
              label="Predicted revenue per week"
              value={<span className="flex items-baseline gap-2">{taka(result.scenario.revenue)} <span className="text-sm"><Change value={result.scenario.revenueChangePercent} /></span></span>}
              hint={`now ${taka(result.current.revenue)} at ${taka(result.current.price)}`}
            />
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Revenue and demand by price</CardTitle>
                <CardDescription>Dashed: current price. Solid: your new price ({taka(result.scenario.price)}, {result.scenario.priceChangePercent > 0 ? '+' : ''}{result.scenario.priceChangePercent}%).</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="h-64">
                  <ResponsiveContainer>
                    <LineChart data={result.curve} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                      <CartesianGrid stroke={gridStroke} vertical={false} />
                      <XAxis dataKey="price" type="number" domain={['dataMin', 'dataMax']} tickFormatter={kTaka} tick={axisTick} tickLine={false} axisLine={{ stroke: '#e4e4e7' }} />
                      <YAxis yAxisId="rev" tickFormatter={kTaka} tick={axisTick} tickLine={false} axisLine={false} width={52} domain={['auto', 'auto']} />
                      <YAxis yAxisId="dem" orientation="right" tick={axisTick} tickLine={false} axisLine={false} width={40} domain={['auto', 'auto']} />
                      <Tooltip content={<ChartTooltip format={(v, name) => (name === 'Revenue' ? taka(Math.round(v)) : num(v, 1))} />} labelFormatter={(v) => taka(Number(v))} />
                      <ReferenceLine yAxisId="rev" x={result.current.price} stroke="#a1a1aa" strokeDasharray="4 4" />
                      <ReferenceLine yAxisId="rev" x={result.scenario.price} stroke="#18181b" />
                      <Line yAxisId="rev" dataKey="revenue" name="Revenue" stroke={SERIES[0]} strokeWidth={2} dot={false} isAnimationActive={false} />
                      <Line yAxisId="dem" dataKey="demand" name="Demand" stroke={SERIES[1]} strokeWidth={2} dot={false} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                <Legend items={[{ label: 'Revenue (left axis)', color: SERIES[0] }, { label: 'Demand (right axis)', color: SERIES[1] }]} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>History used by the model</CardTitle>
                <CardDescription>One dot per week: average verified price and {result.unit}.</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="h-64">
                  <ResponsiveContainer>
                    <ScatterChart margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                      <CartesianGrid stroke={gridStroke} />
                      <XAxis dataKey="price" type="number" name="Price" domain={['auto', 'auto']} tickFormatter={kTaka} tick={axisTick} tickLine={false} axisLine={{ stroke: '#e4e4e7' }} />
                      <YAxis dataKey="quantity" type="number" name="Demand" tick={axisTick} tickLine={false} axisLine={false} width={40} domain={['auto', 'auto']} />
                      <Tooltip
                        content={({ active, payload }) =>
                          active && payload?.length ? (
                            <div className="rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-lg">
                              <div className="text-muted-foreground">Week of {payload[0].payload.weekStart}</div>
                              <div className="tabular font-semibold">{taka(payload[0].payload.price)} · {payload[0].payload.quantity}</div>
                            </div>
                          ) : null
                        }
                      />
                      <Scatter data={result.points} fill={SERIES[0]} isAnimationActive={false} />
                    </ScatterChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          </div>
          <Notice className="mt-4">
            {model.elasticity < 0
              ? `Elasticity ${model.elasticity} means a 1% price rise lowers demand by about ${Math.abs(model.elasticity)}% (and a 1% cut raises it by about as much).`
              : `Elasticity ${model.elasticity} is positive: in this history demand rose with price, so other factors (season, promotions) probably drove demand. Treat the prediction with care.`}{' '}
            This is an estimate from past data, not a promise.
          </Notice>
        </>
      )}
    </div>
  );
}
