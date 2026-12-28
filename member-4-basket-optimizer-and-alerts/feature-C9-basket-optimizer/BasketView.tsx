import { useEffect, useState } from 'react';
import { FolderOpen, Minus, Plus, Save, Search, ShoppingBasket, Sparkles, Store, Trash2, TriangleAlert, X } from 'lucide-react';
import { api, jsonBody, taka, type Flash, type Me } from '../api';
import type { ProductSummary } from './CatalogView';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/form';
import { EmptyState, Notice, PageHeader } from '@/components/ui/misc';
import { cn } from '@/lib/utils';

interface Line {
  variantId: number;
  name: string;
  quantity: number;
}

interface Plan {
  stores: string[];
  lines: Array<{ itemId: string; itemName: string; store: string; unitPrice: number; quantity: number; lineTotal: number }>;
  itemsTotal: number;
  deliveryTotal: number;
  total: number;
}

interface Result {
  missing: string[];
  singleStorePlan: Plan | null;
  splitAcrossStoresPlan: Plan | null;
  recommended: 'single' | 'split' | null;
  savings: number;
}

/** Build a basket, compare single-store vs split-store totals (delivery fee once per store), save and reload. */
export function BasketView({ me, flash }: { me: Me | null; flash: Flash }) {
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<ProductSummary[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [saved, setSaved] = useState<Array<{ id: number; name: string; itemCount: number }>>([]);
  const [basketId, setBasketId] = useState<number | null>(null);
  const [name, setName] = useState('My basket');

  const loadSaved = async () => {
    if (!me) return;
    const { ok, data } = await api('/api/baskets');
    if (ok) setSaved(data);
  };

  useEffect(() => {
    api<Result>('/api/basket').then(({ ok, data }) => ok && setResult(data)); // demo result for guests
    loadSaved();
  }, [me?.id]);

  const find = async () => {
    const { ok, data } = await api<ProductSummary[]>(`/api/products?sort=name&q=${encodeURIComponent(query)}`);
    setMatches(ok ? data.slice(0, 15) : []);
  };

  const add = (product: ProductSummary, variant: { id: number; label: string }) => {
    setLines((current) => {
      const existing = current.find((l) => l.variantId === variant.id);
      if (existing) return current.map((l) => (l.variantId === variant.id ? { ...l, quantity: l.quantity + 1 } : l));
      return [...current, { variantId: variant.id, name: `${product.name} (${variant.label})`, quantity: 1 }];
    });
  };

  const items = () => lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity }));

  const optimize = async () => {
    const { ok, data, error } = await api<Result>('/api/basket/optimize', jsonBody('POST', { items: items() }));
    if (ok) setResult(data);
    else flash('danger', error);
  };

  const save = async () => {
    const { ok, data, error } = await api(basketId ? `/api/baskets/${basketId}` : '/api/baskets', jsonBody(basketId ? 'PUT' : 'POST', { name, items: items() }));
    flash(ok ? 'success' : 'danger', ok ? `Basket "${data.name}" saved.` : error);
    if (ok) {
      setBasketId(data.id);
      setResult(data.result);
      loadSaved();
    }
  };

  const load = async (id: number) => {
    const { ok, data, error } = await api(`/api/baskets/${id}`);
    if (!ok) return flash('danger', error);
    setBasketId(data.id);
    setName(data.name);
    setResult(data.result);
    // names come from the optimizer result lines; fall back to the variant id
    const names = new Map<number, string>();
    for (const plan of [data.result.singleStorePlan, data.result.splitAcrossStoresPlan]) {
      for (const line of plan?.lines ?? []) names.set(Number(line.itemId.replace('variant-', '')), line.itemName);
    }
    setLines(data.items.map((i: any) => ({ variantId: i.variantId, quantity: i.quantity, name: names.get(i.variantId) ?? `Item ${i.variantId} (no verified price)` })));
  };

  const remove = async (id: number) => {
    const { ok, error } = await api(`/api/baskets/${id}`, { method: 'DELETE' });
    flash(ok ? 'success' : 'danger', ok ? 'Basket deleted.' : error);
    if (ok && id === basketId) {
      setBasketId(null);
      setLines([]);
    }
    loadSaved();
  };

  const setQty = (variantId: number, quantity: number) =>
    setLines(lines.map((x) => (x.variantId === variantId ? { ...x, quantity: Math.min(99, Math.max(1, quantity)) } : x)));

  return (
    <div>
      <PageHeader
        title="Smart basket"
        description="Build a shopping list and we work out the cheapest way to buy it, from one store or split across several. Uses verified prices only; each store's delivery fee is counted once."
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_280px]">
        <Card className="self-start">
          <CardHeader>
            <CardTitle>Add products</CardTitle>
            <CardDescription>Search, then pick a pack size.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
                <Input className="pl-9" placeholder="e.g. rice, oil, Lux" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && find()} />
              </div>
              <Button variant="outline" onClick={find}>Find</Button>
            </div>
            {matches.length > 0 && (
              <ul className="max-h-80 divide-y divide-border overflow-y-auto rounded-lg border border-border">
                {matches.map((p) => (
                  <li key={p.id} className="px-3 py-2.5">
                    <div className="text-[13px] font-medium">{p.name}</div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {p.variants.map((v) => (
                        <Button key={v.id} variant="outline" size="xs" onClick={() => add(p, v)}>
                          <Plus /> {v.label}
                        </Button>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card className="self-start">
          <CardHeader className="flex-row items-start justify-between">
            <div>
              <CardTitle>{basketId ? name : 'Your basket'}</CardTitle>
              <CardDescription>{lines.length} item{lines.length === 1 ? '' : 's'}{basketId ? ' · saved' : ''}</CardDescription>
            </div>
            {basketId && (
              <Button variant="ghost" size="xs" onClick={() => { setBasketId(null); setLines([]); setName('My basket'); }}>New basket</Button>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            {lines.length === 0 ? (
              <EmptyState icon={ShoppingBasket} title="Your basket is empty" description="The plans below show a demo basket until you add items." className="py-6" />
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {lines.map((l) => (
                  <li key={l.variantId} className="flex items-center gap-2 px-3 py-2">
                    <span className="min-w-0 flex-1 truncate text-[13px]">{l.name}</span>
                    <div className="flex items-center rounded-lg border border-border">
                      <button type="button" className="flex size-7 cursor-pointer items-center justify-center text-muted-foreground hover:text-foreground" onClick={() => setQty(l.variantId, l.quantity - 1)} aria-label="Decrease"><Minus className="size-3.5" /></button>
                      <input type="number" min={1} max={99} className="tabular w-8 bg-transparent text-center text-[13px] outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none" value={l.quantity} onChange={(e) => setQty(l.variantId, Number(e.target.value))} />
                      <button type="button" className="flex size-7 cursor-pointer items-center justify-center text-muted-foreground hover:text-foreground" onClick={() => setQty(l.variantId, l.quantity + 1)} aria-label="Increase"><Plus className="size-3.5" /></button>
                    </div>
                    <Button variant="ghost" size="icon-sm" className="text-muted-foreground" onClick={() => setLines(lines.filter((x) => x.variantId !== l.variantId))} aria-label="Remove"><X /></Button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-2">
              <Button disabled={lines.length === 0} onClick={optimize}><Sparkles /> Optimize</Button>
              {me && (
                <div className="flex flex-1 gap-2">
                  <Input className="min-w-0 flex-1" value={name} onChange={(e) => setName(e.target.value)} aria-label="Basket name" />
                  <Button variant="outline" disabled={lines.length === 0} onClick={save}><Save /> {basketId ? 'Save' : 'Save basket'}</Button>
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="self-start">
          <CardHeader>
            <CardTitle>Saved baskets</CardTitle>
            <CardDescription>{me ? 'Prices are re-read each time you load one.' : 'Sign in to save baskets.'}</CardDescription>
          </CardHeader>
          <CardContent>
            {me && saved.length > 0 ? (
              <ul className="space-y-1">
                {saved.map((b) => (
                  <li key={b.id} className={cn('group flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted', b.id === basketId && 'bg-muted')}>
                    <button type="button" className="min-w-0 flex-1 cursor-pointer text-left" onClick={() => load(b.id)}>
                      <div className="truncate text-[13px] font-medium">{b.name}</div>
                      <div className="text-xs text-muted-foreground">{b.itemCount} items</div>
                    </button>
                    <Button variant="ghost" size="icon-sm" onClick={() => load(b.id)} aria-label="Load"><FolderOpen /></Button>
                    <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-red-600" onClick={() => remove(b.id)} aria-label="Delete"><Trash2 /></Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-muted-foreground">{me ? 'No saved baskets yet.' : '—'}</p>
            )}
          </CardContent>
        </Card>
      </div>

      {result && (
        <div className="mt-8 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold tracking-tight">Plans</h2>
            {lines.length === 0 && <Badge tone="outline">Demo basket</Badge>}
          </div>
          {result.missing.length > 0 && (
            <Notice tone="warning" icon={TriangleAlert}>No verified price for {result.missing.join(', ')}. These items are left out of both plans.</Notice>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            <PlanCard title="One store" subtitle="Cheapest single store for everything" plan={result.singleStorePlan} empty="No single store has a verified price for every item." best={result.recommended === 'single'} />
            <PlanCard title="Split across stores" subtitle="Cheapest combination of stores" plan={result.splitAcrossStoresPlan} empty="No plan possible." best={result.recommended === 'split'} savings={result.recommended === 'split' ? result.savings : 0} />
          </div>
        </div>
      )}
    </div>
  );
}

function PlanCard({ title, subtitle, plan, empty, best, savings = 0 }: { title: string; subtitle: string; plan: Plan | null; empty: string; best: boolean; savings?: number }) {
  return (
    <Card className={cn('overflow-hidden', best && 'ring-2 ring-zinc-900')}>
      <CardHeader className="flex-row items-start justify-between">
        <div>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{subtitle}</CardDescription>
        </div>
        {best && <Badge tone="solid"><Sparkles /> Best option</Badge>}
      </CardHeader>
      <CardContent>
        {plan ? (
          <>
            <div className="flex items-end justify-between">
              <div>
                <div className="text-xs text-muted-foreground">Total</div>
                <div className="tabular text-3xl font-semibold tracking-tight">{taka(plan.total)}</div>
              </div>
              {savings > 0 && <Badge tone="success" className="text-xs">Saves {taka(savings)}</Badge>}
            </div>
            <ul className="mt-4 divide-y divide-border border-y border-border text-[13px]">
              {plan.lines.map((l) => (
                <li key={l.itemId} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <div className="truncate">{l.itemName}</div>
                    <div className="flex items-center gap-1 text-xs text-muted-foreground"><Store className="size-3" />{l.store} · <span className="tabular">{l.quantity} × {taka(l.unitPrice)}</span></div>
                  </div>
                  <span className="tabular shrink-0 font-medium">{taka(l.lineTotal)}</span>
                </li>
              ))}
            </ul>
            <dl className="tabular mt-3 space-y-1 text-[13px]">
              <div className="flex justify-between"><dt className="text-muted-foreground">Items</dt><dd>{taka(plan.itemsTotal)}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Delivery ({plan.stores.join(', ')})</dt><dd>{taka(plan.deliveryTotal)}</dd></div>
            </dl>
          </>
        ) : (
          <p className="py-6 text-center text-[13px] text-muted-foreground">{empty}</p>
        )}
      </CardContent>
    </Card>
  );
}
