import { useEffect, useState } from 'react';
import { Bell, CircleHelp, Flag, Route, PackageSearch, Search, SlidersHorizontal, TrendingDown, TrendingUp, Minus, BadgeCheck, Clock } from 'lucide-react';
import { api, jsonBody, taka, type Flash, type Me } from '../api';
import { PriceChart, type ChartPoint } from './PriceChart';
import { ReviewsPanel } from './ReviewsPanel';
import { ChannelGapPanel, ForecastBadge, ForecastPanel, ProvenanceDialog, useForecast } from './PlatformPanels';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/form';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { EmptyState, Notice, PageHeader } from '@/components/ui/misc';
import { Segmented, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { cn } from '@/lib/utils';

interface PriceRow {
  listingId: number;
  variantId: number;
  variant: string;
  store: string;
  channel: string;
  region: string;
  price: number;
  perUnit: number | null;
  perUnitLabel: string | null;
  date: string;
  verified: boolean;
  brandDeclared?: boolean;
  stale: boolean;
}

export interface ProductSummary {
  id: number;
  slug: string;
  name: string;
  brand: string;
  category: string;
  channel: string;
  store: string;
  bestVariant: string;
  currentPrice: number;
  originalPrice: number;
  bestPerUnit: number | null;
  perUnitLabel: string | null;
  verified: boolean;
  variants: Array<{ id: number; label: string }>;
  prices: PriceRow[];
}

interface BuyTiming {
  label: 'Good' | 'Fair' | 'High' | 'Not enough data';
  currentPrice: number | null;
  p25: number | null;
  p75: number | null;
  observations: number;
  windowDays: number;
  message: string;
}

interface History {
  variant: { id: number; label: string };
  variants: Array<{ id: number; label: string }>;
  windowDays: number;
  points: ChartPoint[];
  overall: { low: number; high: number; mean: number; count: number } | null;
  channels: Array<{ channel: string; low: number; high: number; mean: number; count: number }>;
  enoughData: boolean;
  buyTiming: BuyTiming;
}

interface Filters {
  categories: string[];
  brands: string[];
  channels: string[];
  regions: string[];
}

const timingStyle: Record<BuyTiming['label'], { tone: 'success' | 'neutral' | 'danger' | 'outline'; icon: typeof TrendingDown; text: string }> = {
  Good: { tone: 'success', icon: TrendingDown, text: 'Good time to buy' },
  Fair: { tone: 'neutral', icon: Minus, text: 'Fair price' },
  High: { tone: 'danger', icon: TrendingUp, text: 'Price is high' },
  'Not enough data': { tone: 'outline', icon: CircleHelp, text: 'Not enough data' },
};

/** Product search & comparison + price history, with alerts, concerns and reviews on the product panel. */
export function CatalogView({ me, flash, onChanged, onSignIn }: { me: Me | null; flash: Flash; onChanged: () => void; onSignIn?: () => void }) {
  const [filters, setFilters] = useState<Filters>({ categories: [], brands: [], channels: [], regions: [] });
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [brand, setBrand] = useState('');
  const [channel, setChannel] = useState('');
  const [region, setRegion] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [sort, setSort] = useState<'unit' | 'price' | 'name'>('unit');
  const [products, setProducts] = useState<ProductSummary[]>([]);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<ProductSummary | null>(null);
  const [showFilters, setShowFilters] = useState(false);

  useEffect(() => {
    api<Filters>('/api/catalog/filters').then(({ ok, data }) => ok && setFilters(data));
    search();
  }, []);

  const search = async () => {
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (category) params.set('category', category);
    if (brand) params.set('brand', brand);
    if (channel) params.set('channel', channel);
    if (region) params.set('region', region);
    if (minPrice) params.set('minPrice', minPrice);
    if (maxPrice) params.set('maxPrice', maxPrice);
    if (verifiedOnly) params.set('verifiedOnly', 'true');
    params.set('sort', sort);
    const { ok, data, error } = await api<ProductSummary[]>(`/api/products?${params.toString()}`);
    setSearched(true);
    setError(ok ? '' : error);
    setProducts(ok ? data : []);
    if (ok && data.length > 0 && (!selected || !data.some((p) => p.id === selected.id))) setSelected(data[0]);
    if (ok && data.length === 0) setSelected(null);
  };

  const activeFilters = [category, brand, channel, region, minPrice, maxPrice].filter(Boolean).length + (verifiedOnly ? 1 : 0);
  const clearFilters = () => {
    setCategory('');
    setBrand('');
    setChannel('');
    setRegion('');
    setMinPrice('');
    setMaxPrice('');
    setVerifiedOnly(false);
  };

  return (
    <div>
      <PageHeader title="Products" description="Compare verified prices across stores. Results are ranked by price per kg, litre or piece, so different pack sizes compare fairly." />

      <Card className="mb-6">
        <CardContent className="space-y-4 p-4">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
              <Input className="h-10 pl-9" placeholder="Search by name, brand or category, e.g. Samsung, rice" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search()} />
            </div>
            <Button variant="outline" className="h-10" onClick={() => setShowFilters((s) => !s)}>
              <SlidersHorizontal /> <span className="hidden sm:inline">Filters</span>
              {activeFilters > 0 && <span className="tabular rounded-full bg-primary px-1.5 text-[10.5px] text-primary-foreground">{activeFilters}</span>}
            </Button>
            <Button className="h-10 px-5" onClick={search}>Search</Button>
          </div>
          {showFilters && (
            <div className="grid grid-cols-2 gap-3 border-t border-border pt-4 md:grid-cols-4 xl:grid-cols-8">
              <FilterSelect label="Category" value={category} onChange={setCategory} options={filters.categories} />
              <FilterSelect label="Brand" value={brand} onChange={setBrand} options={filters.brands} />
              <FilterSelect label="Channel" value={channel} onChange={setChannel} options={filters.channels} />
              <FilterSelect label="Region" value={region} onChange={setRegion} options={filters.regions} />
              <Field label="Min price">
                <Input type="number" min={0} placeholder="৳ 0" value={minPrice} onChange={(e) => setMinPrice(e.target.value)} />
              </Field>
              <Field label="Max price">
                <Input type="number" min={0} placeholder="Any" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} />
              </Field>
              <Field label="Sort by">
                <Select value={sort} onChange={(e) => setSort(e.target.value as any)}>
                  <option value="unit">Unit price</option>
                  <option value="price">Pack price</option>
                  <option value="name">Name A–Z</option>
                </Select>
              </Field>
              <div className="flex flex-col justify-end gap-2">
                <Checkbox label="Verified only" checked={verifiedOnly} onChange={(e) => setVerifiedOnly(e.target.checked)} className="h-9" />
              </div>
              {activeFilters > 0 && (
                <div className="col-span-full -mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                  {activeFilters} filter{activeFilters === 1 ? '' : 's'} set ·
                  <button type="button" className="cursor-pointer font-medium text-foreground underline-offset-2 hover:underline" onClick={clearFilters}>Clear all</button>
                  <span>then press Search</span>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {error && <Notice tone="danger" className="mb-4">{error}</Notice>}

      {searched && !error && products.length === 0 ? (
        <Card>
          <EmptyState icon={PackageSearch} title="No products match these filters" description='Try removing a filter, widening the price range or turning off "Verified only".' />
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
          <div className="lg:sticky lg:top-20 lg:self-start">
            <div className="mb-2 flex items-center justify-between px-1 text-xs text-muted-foreground">
              <span>{products.length} result{products.length === 1 ? '' : 's'}</span>
              <span>{sort === 'unit' ? 'Cheapest per unit first' : sort === 'price' ? 'Cheapest first' : 'A–Z'}</span>
            </div>
            <Card className="overflow-hidden">
              <ul className="max-h-[calc(100vh-12rem)] divide-y divide-border overflow-y-auto">
                {products.map((p) => {
                  const active = selected?.id === p.id;
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelected(p);
                          if (window.innerWidth < 1024) setTimeout(() => document.getElementById('product-panel')?.scrollIntoView({ behavior: 'smooth' }), 50);
                        }}
                        className={cn('relative flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left transition-colors', active ? 'bg-muted' : 'hover:bg-zinc-50')}
                      >
                        {active && <span className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-zinc-900" />}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[13.5px] font-medium">{p.name}</span>
                            {p.verified && <BadgeCheck className="size-3.5 shrink-0 text-emerald-600" aria-label="Verified" />}
                          </div>
                          <div className="mt-0.5 truncate text-xs text-muted-foreground">
                            {p.brand} · {p.category}
                          </div>
                          <div className="mt-0.5 truncate text-xs text-muted-foreground">
                            {p.bestVariant} at {p.store || '—'}
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="tabular text-sm font-semibold">{p.prices.length ? taka(p.currentPrice) : '—'}</div>
                          {p.bestPerUnit !== null && p.perUnitLabel !== 'pcs' && (
                            <div className="tabular text-[11px] text-muted-foreground">{taka(p.bestPerUnit)}/{p.perUnitLabel}</div>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Card>
          </div>

          {selected && <ProductPanel key={selected.slug} summary={selected} me={me} flash={flash} onChanged={onChanged} onSignIn={onSignIn} />}
        </div>
      )}
    </div>
  );
}

function FilterSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: string[] }) {
  return (
    <Field label={label}>
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">All</option>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </Select>
    </Field>
  );
}

function ProductPanel({ summary, me, flash, onChanged, onSignIn }: { summary: ProductSummary; me: Me | null; flash: Flash; onChanged: () => void; onSignIn?: () => void }) {
  const [days, setDays] = useState<30 | 90>(90);
  const [variantId, setVariantId] = useState<number | undefined>(undefined);
  const [history, setHistory] = useState<History | null>(null);
  const [rows, setRows] = useState<PriceRow[]>(summary.prices);
  const [alertMode, setAlertMode] = useState<'target' | 'percent'>('target');
  const [alertValue, setAlertValue] = useState<number>(Math.round(summary.currentPrice * 0.95));
  const [concernType, setConcernType] = useState('misleading price');
  const [concernText, setConcernText] = useState('');
  const [dialog, setDialog] = useState<'alert' | 'concern' | null>(null);
  const [provenanceFor, setProvenanceFor] = useState<number | null>(null);
  const forecast = useForecast(summary.slug);

  useEffect(() => {
    // Full comparison table (the search result may be filtered by channel / region).
    api(`/api/products/${summary.slug}`).then(({ ok, data }) => ok && setRows(data.priceRows));
  }, [summary.slug]);

  useEffect(() => {
    const params = new URLSearchParams({ days: String(days) });
    if (variantId) params.set('variantId', String(variantId));
    api<History>(`/api/products/${summary.slug}/history?${params.toString()}`).then(({ ok, data }) => ok && setHistory(data));
  }, [summary.slug, days, variantId]);

  const watch = async () => {
    const body = alertMode === 'target' ? { productId: summary.id, targetPrice: alertValue } : { productId: summary.id, percentageDrop: alertValue };
    const { ok, error } = await api('/api/watchlist', jsonBody('POST', body));
    flash(ok ? 'success' : 'danger', ok ? `Alert armed for ${summary.name}. It is checked every 15 minutes against verified prices.` : error);
    if (ok) {
      onChanged();
      setDialog(null);
    }
  };

  const raiseConcern = async () => {
    const { ok, error } = await api('/api/concerns', jsonBody('POST', { productId: summary.id, type: concernType, message: concernText }));
    flash(ok ? 'success' : 'danger', ok ? `Concern sent to ${summary.brand}. Your name is hidden from the brand.` : error);
    if (ok) {
      setConcernText('');
      setDialog(null);
    }
  };

  const timing = history?.buyTiming;
  const ts = timing ? timingStyle[timing.label] : null;
  const canAct = me?.role === 'customer' || me?.role === 'admin';
  const verifiedRows = rows.filter((r) => r.verified).length;

  return (
    <div id="product-panel" className="min-w-0 scroll-mt-20 space-y-6">
      <Card>
        <CardContent className="space-y-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                <span className="font-medium text-zinc-700">{summary.brand}</span>
                <span>·</span>
                <span>{summary.category}</span>
              </div>
              <h2 className="mt-1 text-xl font-semibold tracking-tight">{summary.name}</h2>
            </div>
            <div className="flex shrink-0 gap-2">
              {canAct ? (
                <>
                  <Button variant="outline" size="sm" onClick={() => setDialog('concern')}><Flag /> Raise concern</Button>
                  <Button size="sm" onClick={() => setDialog('alert')}><Bell /> Set price alert</Button>
                </>
              ) : (
                !me && onSignIn && <Button variant="outline" size="sm" onClick={onSignIn}><Bell /> Sign in to set alerts</Button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-4">
            <Metric label="Best price" value={summary.prices.length ? taka(summary.currentPrice) : '—'} hint={summary.bestVariant} />
            <Metric label="Per unit" value={summary.bestPerUnit !== null ? `${taka(summary.bestPerUnit)}/${summary.perUnitLabel}` : '—'} hint={summary.store || '—'} />
            <Metric label="Listings" value={String(rows.length)} hint={`${verifiedRows} verified`} />
            <div className="bg-surface p-4">
              <div className="text-xs text-muted-foreground">Buy timing</div>
              {ts && timing ? (
                <>
                  <div className="mt-1"><Badge tone={ts.tone} className="text-xs"><ts.icon /> {timing.label}</Badge></div>
                  <div className="mt-1 text-[11px] text-muted-foreground">{timing.observations} prices · {timing.windowDays} days</div>
                </>
              ) : (
                <div className="mt-1 text-sm text-muted-foreground">…</div>
              )}
            </div>
          </div>
          {timing && <p className="text-[13px] text-muted-foreground">{timing.message} <span className="text-zinc-400">({history?.variant.label})</span></p>}
          {forecast && forecast.variants[0] && (
            <p className="flex flex-wrap items-center gap-1.5 text-[13px] text-muted-foreground">
              Next {forecast.horizonDays} days: <ForecastBadge variant={forecast.variants[0]} />
              <span className="text-zinc-400">({forecast.variants[0].label}; see the Forecast tab)</span>
            </p>
          )}
          {!me && <p className="text-xs text-muted-foreground">Sign in as a customer to set a price alert or raise a concern with the brand.</p>}
        </CardContent>
      </Card>

      <Tabs defaultValue="compare">
        <TabsList>
          <TabsTrigger value="compare">Compare stores</TabsTrigger>
          <TabsTrigger value="history">Price history</TabsTrigger>
          <TabsTrigger value="forecast">Forecast</TabsTrigger>
          <TabsTrigger value="channels">Online vs in-store</TabsTrigger>
          <TabsTrigger value="reviews">Reviews</TabsTrigger>
        </TabsList>

        <TabsContent value="compare">
          <Card className="overflow-hidden">
            <Table wrapperClassName="max-h-[460px]">
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>Store</TH>
                  <TH>Variant</TH>
                  <TH>Region</TH>
                  <TH className="text-right">Price</TH>
                  <TH className="text-right">Per unit</TH>
                  <TH>Status</TH>
                  <TH className="w-0"><span className="sr-only">Provenance</span></TH>
                </TR>
              </THead>
              <TBody>
                {rows.map((r, i) => (
                  <TR key={r.listingId}>
                    <TD>
                      <div className="flex items-center gap-2">
                        {i === 0 && <span className="rounded bg-zinc-900 px-1 py-px text-[9.5px] font-semibold uppercase tracking-wide text-white">Best</span>}
                        <span className="font-medium">{r.store}</span>
                      </div>
                      <div className="text-xs capitalize text-muted-foreground">{r.channel}</div>
                    </TD>
                    <TD className="text-[13px]">{r.variant}</TD>
                    <TD className="text-[13px] text-muted-foreground">{r.region}</TD>
                    <TD className="tabular text-right font-semibold">{taka(r.price)}</TD>
                    <TD className="tabular text-right text-[13px] text-muted-foreground">{r.perUnit !== null ? `${taka(r.perUnit)}/${r.perUnitLabel}` : '—'}</TD>
                    <TD>
                      <div className="flex gap-1">
                        <Badge tone={r.verified ? 'success' : 'outline'}>{r.verified ? 'Verified' : 'Unverified'}</Badge>
                        {r.brandDeclared && <Badge tone="info" title="This price comes from the brand's official price feed, not from a shopper or a store listing import.">Brand-declared</Badge>}
                        {r.stale && <Badge tone="warning" title={`Last seen ${r.date}`}><Clock /> Stale</Badge>}
                      </div>
                    </TD>
                    <TD>
                      <Button variant="ghost" size="xs" onClick={() => setProvenanceFor(r.listingId)} title="Show where this price came from">
                        <Route /> {r.verified ? 'Why verified?' : 'Source'}
                      </Button>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </Card>
        </TabsContent>

        <TabsContent value="history">
          <Card>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <div className="mr-auto">
                  <div className="text-[13px] font-semibold">Verified price history</div>
                  <div className="text-xs text-muted-foreground">Dashed lines mark the 25th and 75th percentiles.</div>
                </div>
                {history && history.variants.length > 1 && (
                  <Select className="w-44" value={history.variant.id} onChange={(e) => setVariantId(Number(e.target.value))}>
                    {history.variants.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                  </Select>
                )}
                <Segmented value={days} onChange={(d) => setDays(d)} options={[{ value: 30, label: '30 days' }, { value: 90, label: '90 days' }]} />
              </div>
              {history && (
                <>
                  {!history.enoughData && <Notice tone="warning" icon={CircleHelp}>Not enough data: fewer than 5 verified prices in the last {history.windowDays} days.</Notice>}
                  <PriceChart points={history.points} p25={history.buyTiming.p25} p75={history.buyTiming.p75} />
                  <div className="overflow-hidden rounded-lg border border-border">
                    <Table>
                      <THead>
                        <TR className="hover:bg-transparent">
                          <TH>Channel</TH>
                          <TH className="text-right">Low</TH>
                          <TH className="text-right">Mean</TH>
                          <TH className="text-right">High</TH>
                          <TH className="text-right">Points</TH>
                        </TR>
                      </THead>
                      <TBody className="tabular text-[13px]">
                        {history.channels.map((c) => (
                          <TR key={c.channel}>
                            <TD className="capitalize">{c.channel}</TD>
                            <TD className="text-right">{taka(c.low)}</TD>
                            <TD className="text-right">{taka(Math.round(c.mean))}</TD>
                            <TD className="text-right">{taka(c.high)}</TD>
                            <TD className="text-right text-muted-foreground">{c.count}</TD>
                          </TR>
                        ))}
                        {history.overall && (
                          <TR className="bg-zinc-50 font-semibold">
                            <TD>All channels</TD>
                            <TD className="text-right">{taka(history.overall.low)}</TD>
                            <TD className="text-right">{taka(Math.round(history.overall.mean))}</TD>
                            <TD className="text-right">{taka(history.overall.high)}</TD>
                            <TD className="text-right">{history.overall.count}</TD>
                          </TR>
                        )}
                      </TBody>
                    </Table>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="forecast">
          <ForecastPanel forecast={forecast} />
        </TabsContent>

        <TabsContent value="channels">
          <ChannelGapPanel slug={summary.slug} />
        </TabsContent>

        <TabsContent value="reviews">
          <Card>
            <CardContent>
              <ReviewsPanel productId={summary.id} me={me} flash={flash} />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <ProvenanceDialog listingId={provenanceFor} onClose={() => setProvenanceFor(null)} />

      <Dialog open={dialog === 'alert'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Set a price alert</DialogTitle>
            <DialogDescription>We check verified prices for {summary.name} every 15 minutes and notify you when it drops.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Segmented value={alertMode} onChange={setAlertMode} options={[{ value: 'target', label: 'Target price' }, { value: 'percent', label: 'Percentage drop' }]} />
            <Field label={alertMode === 'target' ? 'Alert me when the price is at or below (৳)' : 'Alert me when the price drops by (%)'} hint={`Current best price ${taka(summary.currentPrice)}`}>
              <Input type="number" className="tabular" value={alertValue} onChange={(e) => setAlertValue(Number(e.target.value))} />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>Cancel</Button>
            <Button onClick={watch}><Bell /> Arm alert</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === 'concern'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Raise a concern with {summary.brand}</DialogTitle>
            <DialogDescription>The brand sees an anonymous label, never your name. Unanswered concerns are escalated after 5 days.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Field label="Type">
              <Select value={concernType} onChange={(e) => setConcernType(e.target.value)}>
                <option value="misleading price">Misleading price</option>
                <option value="fake discount">Fake discount</option>
                <option value="product issue">Product issue</option>
              </Select>
            </Field>
            <Field label="What happened?" hint="At least 10 characters.">
              <Textarea rows={4} value={concernText} onChange={(e) => setConcernText(e.target.value)} />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>Cancel</Button>
            <Button onClick={raiseConcern}>Send concern</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="min-w-0 bg-surface p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="tabular mt-1 truncate text-lg font-semibold tracking-tight">{value}</div>
      {hint && <div className="truncate text-[11px] text-muted-foreground">{hint}</div>}
    </div>
  );
}
