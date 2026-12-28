import { useMemo, useState, type FormEvent } from 'react';
import { Download, FileUp, Pencil, Plus, Upload } from 'lucide-react';
import { api, jsonBody, taka } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/form';
import { EmptyState, Notice, PageHeader } from '@/components/ui/misc';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { downloadCsv, fmtDate, isBrandAdmin, LoadError, ReadOnlyNotice, readFileText, useApi, type BrandPageProps } from './shared';

const rowTone = { imported: 'success', updated: 'info', unchanged: 'outline', rejected: 'danger' } as const;
const emptyVariant = { label: '', quantity: '1', unit: 'pcs', sku: '', gtin: '', msrp: '' };

/** B2: product variants with SKU / GTIN / MSRP, and the official price feed (CSV upload with a row-by-row report). */
export function CatalogFeedPage({ me, flash }: BrandPageProps) {
  const catalog = useApi<any>('/api/brand/catalog');
  const uploads = useApi<any[]>('/api/brand/catalog/feed/uploads');
  const official = useApi<any[]>('/api/brand/catalog/official-prices');
  const admin = isBrandAdmin(me);
  const [editing, setEditing] = useState<any | null>(null);
  const [creating, setCreating] = useState<null | { productId?: number; productName?: string }>(null);
  const [report, setReport] = useState<any | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');

  const products = useMemo(
    () => (catalog.data?.products ?? []).filter((p: any) => !query || p.name.toLowerCase().includes(query.toLowerCase()) || p.variants.some((v: any) => v.sku?.toLowerCase().includes(query.toLowerCase()))),
    [catalog.data, query],
  );

  const upload = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    const csv = await readFileText(file);
    const { ok, data, error } = await api('/api/brand/catalog/feed', jsonBody('POST', { fileName: file.name, csv }));
    setBusy(false);
    if (!ok) return flash('danger', error);
    const u = data.upload;
    flash(u.rejectedRows ? 'info' : 'success', `${u.importedRows} new, ${u.updatedRows} updated, ${u.rejectedRows} rejected.`);
    setReport({ upload: u, report: data.report, mapScan: data.mapScan });
    setFile(null);
    uploads.reload();
    official.reload();
    catalog.reload();
  };

  const openReport = async (id: number) => {
    const { ok, data } = await api(`/api/brand/catalog/feed/uploads/${id}`);
    if (ok) setReport(data);
  };

  return (
    <div>
      <PageHeader
        title="Catalog & price feed"
        description="Give each variant a SKU, GTIN and MSRP, then upload your official prices per channel. Shoppers see these prices marked “Brand-declared”."
        actions={admin && <Button size="sm" onClick={() => setCreating({})}><Plus /> New product</Button>}
      />
      <ReadOnlyNotice me={me} what="the catalog and price feed" />
      <LoadError error={catalog.error} />

      <Tabs defaultValue="catalog">
        <TabsList>
          <TabsTrigger value="catalog">Variants</TabsTrigger>
          <TabsTrigger value="feed">Price feed upload</TabsTrigger>
          <TabsTrigger value="official">Official prices ({official.data?.length ?? 0})</TabsTrigger>
        </TabsList>

        <TabsContent value="catalog">
          <Card>
            <CardContent className="space-y-3 px-2 pb-2 pt-4">
              <div className="px-3">
                <Input placeholder="Filter by product or SKU" value={query} onChange={(e) => setQuery(e.target.value)} className="max-w-xs" />
              </div>
              <Table>
                <THead>
                  <TR>
                    <TH>Product</TH>
                    <TH>Variant</TH>
                    <TH>SKU</TH>
                    <TH>GTIN</TH>
                    <TH className="text-right">MSRP</TH>
                    <TH className="text-right">Listings</TH>
                    <TH className="text-right">Official prices</TH>
                    {admin && <TH />}
                  </TR>
                </THead>
                <TBody>
                  {products.flatMap((p: any) =>
                    p.variants.map((v: any, i: number) => (
                      <TR key={v.id}>
                        <TD className="max-w-[260px]">
                          {i === 0 && (
                            <>
                              <div className="truncate text-[13px] font-medium">{p.name}</div>
                              <div className="text-xs text-muted-foreground">{p.category}</div>
                            </>
                          )}
                        </TD>
                        <TD className="text-[13px]">{v.label} <span className="text-muted-foreground">({v.quantity} {v.unit})</span></TD>
                        <TD className="font-mono text-xs">{v.sku ?? <span className="text-muted-foreground">—</span>}</TD>
                        <TD className="font-mono text-xs">{v.gtin ?? <span className="text-muted-foreground">—</span>}</TD>
                        <TD className="tabular text-right">{taka(v.msrp)}</TD>
                        <TD className="tabular text-right text-muted-foreground">{v.listings}</TD>
                        <TD className="tabular text-right">{v.officialPrices}</TD>
                        {admin && (
                          <TD className="whitespace-nowrap text-right">
                            <Button variant="ghost" size="xs" onClick={() => setEditing({ ...v, productName: p.name })}><Pencil /> Edit</Button>
                            {i === p.variants.length - 1 && (
                              <Button variant="ghost" size="xs" onClick={() => setCreating({ productId: p.id, productName: p.name })}><Plus /> Variant</Button>
                            )}
                          </TD>
                        )}
                      </TR>
                    )),
                  )}
                </TBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="feed" className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
            <Card>
              <CardHeader>
                <CardTitle>Upload official prices</CardTitle>
                <CardDescription>
                  Columns: <code>sku, channel, store, price</code>. Each row is checked on its own; good rows are saved and bad rows are listed with the reason. Uploading again updates the same prices, it never duplicates them.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {admin ? (
                  <form onSubmit={upload} className="flex flex-wrap items-end gap-3">
                    <Field label="CSV file" className="min-w-64 flex-1">
                      <Input type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                    </Field>
                    <Button type="submit" disabled={!file || busy}><Upload /> {busy ? 'Uploading…' : 'Upload'}</Button>
                    <Button type="button" variant="outline" onClick={() => downloadCsv('/api/brand/catalog/feed/template.csv', 'price-feed-template.csv', flash)}><Download /> Template</Button>
                  </form>
                ) : (
                  <p className="text-sm text-muted-foreground">Only the Brand Admin can upload a price feed.</p>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Recent uploads</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {(uploads.data ?? []).length === 0 && <EmptyState icon={FileUp} title="No uploads yet" className="py-6" />}
                {(uploads.data ?? []).map((u) => (
                  <button key={u.id} type="button" onClick={() => openReport(u.id)} className="w-full cursor-pointer rounded-lg border border-border px-3 py-2 text-left hover:bg-muted/60">
                    <div className="truncate text-[13px] font-medium">{u.fileName}</div>
                    <div className="text-xs text-muted-foreground">
                      {fmtDate(u.createdAt)} · {u.importedRows} new · {u.updatedRows} updated · {u.rejectedRows} rejected
                    </div>
                  </button>
                ))}
              </CardContent>
            </Card>
          </div>

          {report && (
            <Card>
              <CardHeader>
                <CardTitle>Row report: {report.upload.fileName}</CardTitle>
                <CardDescription>
                  {report.upload.totalRows} rows · {report.upload.importedRows} new · {report.upload.updatedRows} updated or unchanged · {report.upload.rejectedRows} rejected
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {report.mapScan && report.mapScan.created > 0 && (
                  <Notice tone="warning">The price check after this upload found {report.mapScan.created} new MAP violation(s). See Price compliance.</Notice>
                )}
                <Table wrapperClassName="max-h-96">
                  <THead>
                    <TR>
                      <TH>Line</TH>
                      <TH>SKU</TH>
                      <TH>Result</TH>
                      <TH>Reason</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {report.report.map((r: any) => (
                      <TR key={r.line}>
                        <TD className="tabular text-muted-foreground">{r.line}</TD>
                        <TD className="font-mono text-xs">{r.sku || '—'}</TD>
                        <TD><Badge tone={rowTone[r.status as keyof typeof rowTone]}>{r.status}</Badge></TD>
                        <TD className="text-[13px] text-muted-foreground">{r.reason ?? ''}</TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="official">
          <Card>
            <CardContent className="px-2 pb-2 pt-2">
              {(official.data ?? []).length === 0 ? (
                <EmptyState title="No official prices yet" description="Upload a price feed to publish them." />
              ) : (
                <Table>
                  <THead>
                    <TR>
                      <TH>Product</TH>
                      <TH>SKU</TH>
                      <TH>Store</TH>
                      <TH>Channel</TH>
                      <TH className="text-right">Official price</TH>
                      <TH>Updated</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {(official.data ?? []).map((o) => (
                      <TR key={o.id}>
                        <TD className="text-[13px]">{o.productName} <span className="text-muted-foreground">· {o.variant}</span></TD>
                        <TD className="font-mono text-xs">{o.sku}</TD>
                        <TD className="text-[13px]">{o.store}</TD>
                        <TD className="text-[13px] capitalize text-muted-foreground">{o.channel}</TD>
                        <TD className="tabular text-right font-semibold">{taka(o.price)}</TD>
                        <TD className="text-[13px] text-muted-foreground">{fmtDate(o.updatedAt)}</TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <EditVariantDialog variant={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); catalog.reload(); }} flash={flash} />
      <CreateDialog target={creating} catalog={catalog.data} onClose={() => setCreating(null)} onSaved={() => { setCreating(null); catalog.reload(); }} flash={flash} />
    </div>
  );
}

function EditVariantDialog({ variant, onClose, onSaved, flash }: { variant: any | null; onClose: () => void; onSaved: () => void; flash: BrandPageProps['flash'] }) {
  const [form, setForm] = useState<any>(null);
  if (variant && (!form || form.id !== variant.id)) setForm({ id: variant.id, label: variant.label, sku: variant.sku ?? '', gtin: variant.gtin ?? '', msrp: variant.msrp ?? '' });
  const save = async () => {
    const { ok, error } = await api(`/api/brand/catalog/variants/${form.id}`, jsonBody('PATCH', { label: form.label, sku: form.sku, gtin: form.gtin, msrp: form.msrp === '' ? 0 : Number(form.msrp) }));
    flash(ok ? 'success' : 'danger', ok ? 'Variant saved.' : error);
    if (ok) onSaved();
  };
  return (
    <Dialog open={!!variant} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit variant</DialogTitle>
          <DialogDescription>{variant?.productName}</DialogDescription>
        </DialogHeader>
        {form && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Label"><Input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} /></Field>
            <Field label="SKU"><Input value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} /></Field>
            <Field label="GTIN / barcode" hint="8, 12, 13 or 14 digits"><Input value={form.gtin} onChange={(e) => setForm({ ...form, gtin: e.target.value })} /></Field>
            <Field label="MSRP (৳)" hint="Leave empty for none"><Input type="number" min={0} value={form.msrp} onChange={(e) => setForm({ ...form, msrp: e.target.value })} /></Field>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CreateDialog({ target, catalog, onClose, onSaved, flash }: { target: null | { productId?: number; productName?: string }; catalog: any; onClose: () => void; onSaved: () => void; flash: BrandPageProps['flash'] }) {
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [v, setV] = useState(emptyVariant);
  const isVariant = !!target?.productId;
  const save = async () => {
    const variant = { label: v.label, quantity: Number(v.quantity), unit: v.unit, sku: v.sku || undefined, gtin: v.gtin || undefined, msrp: v.msrp ? Number(v.msrp) : undefined };
    const { ok, error } = isVariant
      ? await api(`/api/brand/catalog/products/${target!.productId}/variants`, jsonBody('POST', variant))
      : await api('/api/brand/catalog/products', jsonBody('POST', { name, categoryId: Number(categoryId), variant }));
    flash(ok ? 'success' : 'danger', ok ? (isVariant ? 'Variant added.' : 'Product added to your catalog.') : error);
    if (ok) {
      setName('');
      setV(emptyVariant);
      onSaved();
    }
  };
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{isVariant ? 'Add a variant' : 'Add a product'}</DialogTitle>
          {isVariant && <DialogDescription>{target?.productName}</DialogDescription>}
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {!isVariant && (
            <>
              <Field label="Product name" className="sm:col-span-2"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
              <Field label="Category" className="sm:col-span-2">
                <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                  <option value="">Choose…</option>
                  {(catalog?.categories ?? []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </Field>
            </>
          )}
          <Field label="Variant label"><Input value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} placeholder="4GB/128GB" /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Size"><Input type="number" min={0} value={v.quantity} onChange={(e) => setV({ ...v, quantity: e.target.value })} /></Field>
            <Field label="Unit">
              <Select value={v.unit} onChange={(e) => setV({ ...v, unit: e.target.value })}>
                {(catalog?.units ?? ['pcs']).map((u: string) => <option key={u}>{u}</option>)}
              </Select>
            </Field>
          </div>
          <Field label="SKU"><Input value={v.sku} onChange={(e) => setV({ ...v, sku: e.target.value })} /></Field>
          <Field label="GTIN"><Input value={v.gtin} onChange={(e) => setV({ ...v, gtin: e.target.value })} /></Field>
          <Field label="MSRP (৳)"><Input type="number" min={0} value={v.msrp} onChange={(e) => setV({ ...v, msrp: e.target.value })} /></Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
