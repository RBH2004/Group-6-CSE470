import { useState } from 'react';
import { Calculator, Plus, Trash2 } from 'lucide-react';
import { api, jsonBody, taka } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox, Field, Input, Select } from '@/components/ui/form';
import { Notice, PageHeader } from '@/components/ui/misc';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';

interface Offer {
  id: number;
  label: string;
  price: string;
  pack: string;
  vatIncluded: boolean;
  deliveryFee: string;
}

/** P2 – compare offers fairly: VAT, multipacks ("2 x 500 g") and delivery fees become one per-unit price. */
export function CalculatorPage() {
  const [compareUnit, setCompareUnit] = useState('');
  const [offers, setOffers] = useState<Offer[]>([
    { id: 1, label: 'Shop A', price: '480', pack: '2 x 500 g', vatIncluded: true, deliveryFee: '0' },
    { id: 2, label: 'Online B', price: '890', pack: '2 kg', vatIncluded: false, deliveryFee: '60' },
  ]);
  const [results, setResults] = useState<Record<number, { ok: boolean; data: any; error: string }>>({});

  const update = (id: number, patch: Partial<Offer>) => setOffers((list) => list.map((o) => (o.id === id ? { ...o, ...patch } : o)));

  const calculate = async () => {
    const next: typeof results = {};
    for (const o of offers) {
      next[o.id] = await api('/api/normalize', jsonBody('POST', { price: Number(o.price), pack: o.pack, vatIncluded: o.vatIncluded, deliveryFee: Number(o.deliveryFee || 0), ...(compareUnit ? { compareUnit } : {}) }));
    }
    setResults(next);
  };

  const ok = offers.filter((o) => results[o.id]?.ok);
  const best = ok.length ? ok.reduce((a, b) => (results[a.id].data.perUnit <= results[b.id].data.perUnit ? a : b)) : null;

  return (
    <div className="space-y-6">
      <PageHeader title="Unit price calculator" description="Enter offers as you see them. We add VAT when the price excludes it, add the delivery fee, split multipacks and give one price per kg, litre or piece. Offers in different kinds of unit are rejected." />
      <Card>
        <CardHeader><CardTitle>Offers</CardTitle><CardDescription>Pack examples: 500 g, 2 x 500 g, 1.25 L, 6 pcs. VAT is {`5%`} when the shelf price excludes it.</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          {offers.map((o) => (
            <div key={o.id} className="grid items-end gap-2 sm:grid-cols-[1fr_110px_130px_110px_auto_auto]">
              <Field label="Offer"><Input value={o.label} onChange={(e) => update(o.id, { label: e.target.value })} /></Field>
              <Field label="Price (৳)"><Input type="number" min={0} value={o.price} onChange={(e) => update(o.id, { price: e.target.value })} /></Field>
              <Field label="Pack"><Input value={o.pack} onChange={(e) => update(o.id, { pack: e.target.value })} /></Field>
              <Field label="Delivery (৳)"><Input type="number" min={0} value={o.deliveryFee} onChange={(e) => update(o.id, { deliveryFee: e.target.value })} /></Field>
              <Checkbox label="VAT included" checked={o.vatIncluded} onChange={(e) => update(o.id, { vatIncluded: e.target.checked })} className="h-9" />
              <Button variant="ghost" size="icon" aria-label="Remove offer" onClick={() => setOffers((l) => l.filter((x) => x.id !== o.id))}><Trash2 /></Button>
            </div>
          ))}
          <div className="flex flex-wrap items-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setOffers((l) => [...l, { id: Date.now(), label: `Offer ${l.length + 1}`, price: '', pack: '', vatIncluded: true, deliveryFee: '0' }])}><Plus /> Add offer</Button>
            <Field label="Compare against (optional)" className="ml-auto w-48">
              <Select value={compareUnit} onChange={(e) => setCompareUnit(e.target.value)}>
                <option value="">Any unit</option>
                <option value="kg">Weight (kg)</option>
                <option value="l">Volume (litre)</option>
                <option value="pcs">Pieces</option>
              </Select>
            </Field>
            <Button onClick={calculate}><Calculator /> Calculate</Button>
          </div>
        </CardContent>
      </Card>

      {Object.keys(results).length > 0 && (
        <Card className="overflow-hidden">
          <Table>
            <THead><TR className="hover:bg-transparent"><TH>Offer</TH><TH className="text-right">You pay</TH><TH className="text-right">Per unit</TH><TH>How</TH></TR></THead>
            <TBody className="text-[13px]">
              {offers.map((o) => {
                const r = results[o.id];
                if (!r) return null;
                return (
                  <TR key={o.id}>
                    <TD className="font-medium">{o.label} {best?.id === o.id && <Badge tone="success">Cheapest</Badge>}</TD>
                    {r.ok ? (
                      <>
                        <TD className="tabular text-right">{taka(r.data.total)}</TD>
                        <TD className="tabular text-right font-semibold">{taka(r.data.perUnit)}/{r.data.perUnitLabel}</TD>
                        <TD className="text-xs text-muted-foreground">{r.data.explanation}</TD>
                      </>
                    ) : (
                      <TD colSpan={3}><Notice tone="danger" className="py-1.5">{r.error}</Notice></TD>
                    )}
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
