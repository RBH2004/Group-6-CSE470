import { useEffect, useState, type ReactNode } from 'react';
import { BadgePercent, CircleCheck, CircleHelp, Cpu, Search, TriangleAlert } from 'lucide-react';
import { api, jsonBody, taka } from '../api';
import type { ProductSummary } from './CatalogView';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Input, Select } from '@/components/ui/form';
import { EmptyState, Notice, PageHeader } from '@/components/ui/misc';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { cn } from '@/lib/utils';

const verdictTone = (v?: string) => (v === 'Inflated' ? 'danger' : v === 'Genuine' ? 'success' : 'warning');

/** "Was X, Now Y" checked against the product's verified prices of the last 30 days. */
export function DiscountView() {
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<ProductSummary[]>([]);
  const [product, setProduct] = useState<ProductSummary | null>(null);
  const [variantId, setVariantId] = useState<number | undefined>();
  const [was, setWas] = useState<number>(0);
  const [now, setNow] = useState<number>(0);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState('');
  const [python, setPython] = useState<any>(null);
  const [promotions, setPromotions] = useState<any[]>([]);

  useEffect(() => {
    api<any[]>('/api/promotions').then(({ ok, data }) => ok && setPromotions(data));
  }, []);

  const find = async () => {
    const { ok, data } = await api<ProductSummary[]>(`/api/products?sort=name&q=${encodeURIComponent(query)}`);
    setMatches(ok ? data.slice(0, 20) : []);
  };

  const choose = (p: ProductSummary) => {
    setProduct(p);
    setVariantId(p.variants[0]?.id);
    setNow(p.currentPrice);
    setWas(Math.round(p.currentPrice * 1.3));
    setResult(null);
    setPython(null);
  };

  const check = async () => {
    if (!product) return;
    const { ok, data, error } = await api('/api/discount-check', jsonBody('POST', { productId: product.id, variantId, claimedOriginalPrice: was, currentPrice: now }));
    setResult(ok ? data : null);
    setError(ok ? '' : error);
  };

  const askPython = async () => {
    const { data } = await api('/api/python/predict-discount', jsonBody('POST', { productId: product?.id, claimedOriginalPrice: was, currentPrice: now }));
    setPython(data);
  };

  const claimed = was > 0 && now > 0 ? Math.round(((was - now) / was) * 100) : null;
  const inflated = promotions.filter((p) => p.verdict === 'Inflated').length;
  const genuine = promotions.filter((p) => p.verdict === 'Genuine').length;

  return (
    <div>
      <PageHeader
        title="Discount checker"
        description='Is that "mega sale" real? A "was" price is inflated when it is above the highest verified price of the last 30 days.'
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Check a sale banner</CardTitle>
            <CardDescription>Find the product, then enter the prices shown on the banner.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <Field label="Product">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
                  <Input className="pl-9" placeholder="e.g. Galaxy A15, Miniket" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && find()} />
                </div>
                <Button variant="outline" onClick={find}>Find</Button>
              </div>
              {matches.length > 0 && (
                <div className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-border">
                  {matches.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => choose(m)}
                      className={cn('flex w-full cursor-pointer items-center justify-between gap-2 border-b border-border px-3 py-2 text-left text-[13px] last:border-0 hover:bg-zinc-50', product?.id === m.id && 'bg-muted font-medium')}
                    >
                      <span className="truncate">{m.name}</span>
                      <span className="tabular shrink-0 text-xs text-muted-foreground">{taka(m.currentPrice)}</span>
                    </button>
                  ))}
                </div>
              )}
            </Field>

            {product && (
              <>
                {product.variants.length > 1 && (
                  <Field label="Pack size / model">
                    <Select value={variantId} onChange={(e) => setVariantId(Number(e.target.value))}>
                      {product.variants.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                    </Select>
                  </Field>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <Field label='"Was" price (৳)'>
                    <Input type="number" className="tabular" value={was} onChange={(e) => setWas(Number(e.target.value))} />
                  </Field>
                  <Field label='"Now" price (৳)'>
                    <Input type="number" className="tabular" value={now} onChange={(e) => setNow(Number(e.target.value))} />
                  </Field>
                </div>
                {claimed !== null && <p className="text-xs text-muted-foreground">The banner claims <span className="tabular font-medium text-foreground">{claimed}% off</span>.</p>}
                <div className="flex gap-2">
                  <Button className="flex-1" onClick={check}><BadgePercent /> Check discount</Button>
                  <Button variant="outline" onClick={askPython}><Cpu /> ML z-score</Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Verdict</CardTitle>
            <CardDescription>Based on verified community and store prices.</CardDescription>
          </CardHeader>
          <CardContent>
            {error && <Notice tone="danger" className="mb-4">{error}</Notice>}
            {result ? (
              <div className="space-y-4">
                <Verdict verdict={result.verdict} />
                <p className="text-sm text-zinc-700">{result.message}</p>
                <dl className="divide-y divide-border rounded-lg border border-border text-[13px]">
                  <Row label="Variant" value={result.variant?.label} />
                  <Row label="Claimed discount" value={`${result.claimedDiscountPercent}%`} />
                  <Row label={`Verified prices (${result.windowDays} days)`} value={result.verifiedObservations} />
                  <Row label="Highest verified price" value={taka(result.highestVerifiedPrice)} strong />
                  <Row label="Seen" value={`${result.highestVerifiedDate ?? '—'}${result.highestVerifiedStore ? ` at ${result.highestVerifiedStore}` : ''}`} />
                  <Row label="Channel" value={result.highestVerifiedChannel ?? '—'} />
                </dl>
                {result.title && (
                  <p className="text-xs text-muted-foreground">
                    Listed promotion “{result.title}” at {result.store}. Judged against verified prices in the 30 days before it started.
                  </p>
                )}
              </div>
            ) : (
              !error && <EmptyState icon={BadgePercent} title="No check yet" description='Pick a product, enter the banner prices and press "Check discount". Or click a promotion below.' className="py-10" />
            )}
            {python && (
              <div className="mt-4 rounded-lg border border-border bg-background p-3 text-[13px]">
                <div className="mb-1 flex items-center gap-1.5 text-xs font-medium"><Cpu className="size-3.5" /> ML engine{python.verdict ? <Badge tone="neutral" className="ml-1">{python.verdict}</Badge> : null}</div>
                <p className="text-zinc-700">{python.explanation ?? python.message}</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6 overflow-hidden">
        <CardHeader className="pb-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <CardTitle>Promotions running now</CardTitle>
            <CardDescription>Each “was” price compared with the highest verified price in the 30 days before the promotion started. Click a row for details.</CardDescription>
          </div>
          {promotions.length > 0 && (
            <div className="flex gap-1.5">
              <Badge tone="danger">{inflated} inflated</Badge>
              <Badge tone="success">{genuine} genuine</Badge>
            </div>
          )}
        </CardHeader>
        <Table wrapperClassName="border-t border-border">
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Promotion</TH>
              <TH>Product</TH>
              <TH>Store</TH>
              <TH className="text-right">Was</TH>
              <TH className="text-right">Now</TH>
              <TH className="text-right">30-day high</TH>
              <TH>Verdict</TH>
            </TR>
          </THead>
          <TBody>
            {promotions.map((p) => (
              <TR
                key={p.id}
                className="cursor-pointer"
                onClick={() => {
                  setResult({ ...p, variant: { label: p.variant } });
                  setError('');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                <TD className="font-medium">{p.title}</TD>
                <TD>
                  <div className="text-[13px]">{p.productName}</div>
                  <div className="text-xs text-muted-foreground">{p.variant}</div>
                </TD>
                <TD className="text-[13px]">{p.store}</TD>
                <TD className="tabular text-right text-[13px] text-muted-foreground line-through decoration-zinc-300">{taka(p.claimedOriginalPrice)}</TD>
                <TD className="tabular text-right font-medium">{taka(p.promoPrice)}</TD>
                <TD className="tabular text-right text-[13px]">{taka(p.highestVerifiedPrice)}</TD>
                <TD><Badge tone={verdictTone(p.verdict)}>{p.verdict}</Badge></TD>
              </TR>
            ))}
            {promotions.length === 0 && (
              <TR><TD colSpan={7} className="py-8 text-center text-muted-foreground">No promotions are running.</TD></TR>
            )}
          </TBody>
        </Table>
      </Card>
    </div>
  );
}

function Verdict({ verdict }: { verdict: string }) {
  const map = {
    Inflated: { icon: TriangleAlert, cls: 'border-red-200 bg-red-50 text-red-700', title: 'Inflated discount', sub: 'The "was" price is higher than any verified price.' },
    Genuine: { icon: CircleCheck, cls: 'border-emerald-200 bg-emerald-50 text-emerald-700', title: 'Genuine discount', sub: 'The "was" price matches verified prices.' },
  } as const;
  const v = map[verdict as keyof typeof map] ?? { icon: CircleHelp, cls: 'border-amber-200 bg-amber-50 text-amber-800', title: 'Insufficient data', sub: 'Fewer than 5 verified prices in 30 days.' };
  return (
    <div className={cn('flex items-center gap-3 rounded-xl border p-4', v.cls)}>
      <v.icon className="size-6 shrink-0" />
      <div>
        <div className="font-semibold">{v.title}</div>
        <div className="text-xs opacity-80">{v.sub}</div>
      </div>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 px-3 py-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn('tabular text-right', strong && 'font-semibold')}>{value}</dd>
    </div>
  );
}
