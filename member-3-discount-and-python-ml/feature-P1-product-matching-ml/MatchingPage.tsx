import { useState } from 'react';
import { FileUp, GitMerge, Search, Target } from 'lucide-react';
import { api, jsonBody, taka, type Flash } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { EmptyState, Notice, PageHeader } from '@/components/ui/misc';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { KpiCard, readFileText, useApi } from '../brand/shared';

const statusTone: Record<string, 'success' | 'warning' | 'info' | 'danger' | 'outline'> = {
  auto_matched: 'success',
  linked: 'success',
  pending_review: 'warning',
  new_product: 'info',
  rejected: 'danger',
};
const SAMPLE = `title,brand,gtin,category,pack,store,price
Samsung Galaxy A25 5G 8GB / 256GB Official,Samsung,,,,Daraz,35999
Teer Soybean,Teer,,,5 L,Chaldal,845
Ispahani Mirzapore Best Leaf Tea,Ispahani,,Tea & Coffee,400 g,Shwapno,260`;

/** P1 – match store listings to the catalog: GTIN first, then text similarity (≥ 0.85 auto, 0.60–0.85 moderator, < 0.60 new product). */
export function MatchingPage({ flash, onOpenModeration }: { flash: Flash; onOpenModeration: () => void }) {
  const [status, setStatus] = useState('');
  const candidates = useApi<any[]>(`/api/matching/candidates${status ? `?status=${status}` : ''}`);
  const evaluation = useApi<any>('/api/matching/evaluation');
  const [preview, setPreview] = useState({ title: 'Galaxy A15 8GB/256GB (Official)', brand: 'Samsung', gtin: '' });
  const [result, setResult] = useState<any>(null);
  const [csv, setCsv] = useState(SAMPLE);
  const [report, setReport] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  const runPreview = async () => {
    const body = { title: preview.title, ...(preview.brand ? { brand: preview.brand } : {}), ...(preview.gtin ? { gtin: preview.gtin } : {}) };
    const { ok, data, error } = await api('/api/matching/preview', jsonBody('POST', body));
    if (ok) setResult(data);
    else flash('danger', error);
  };

  const runImport = async () => {
    setBusy(true);
    const { ok, data, error } = await api('/api/matching/import', jsonBody('POST', { csv }));
    setBusy(false);
    if (!ok) return flash('danger', error);
    setReport(data);
    flash('success', `Imported ${data.summary.total} rows: ${data.summary.autoMatched} matched, ${data.summary.pendingReview} to review, ${data.summary.newProducts} new, ${data.summary.rejected} rejected.`);
    candidates.reload();
  };

  const ev = evaluation.data?.python ?? evaluation.data?.typescript;

  return (
    <div className="space-y-6">
      <PageHeader title="Product matching" description="Store listings are matched to catalog products: an exact GTIN wins, otherwise text similarity of title, brand and specs decides. Unclear matches go to the moderation console." />

      {ev && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard label="Precision on labelled pairs" value={`${Math.round(ev.precision * 1000) / 10}%`} hint={`${ev.pairs} pairs (minimum ${evaluation.data.minimumPairs})`} />
          <KpiCard label="Recall" value={`${Math.round(ev.recall * 1000) / 10}%`} hint={`${ev.truePositives} true matches found automatically`} />
          <KpiCard label="Sent to a moderator" value={ev.sentToReview} hint={`similarity ${evaluation.data.thresholds.review}–${evaluation.data.thresholds.auto}`} />
          <KpiCard label="Engine" value={evaluation.data.python ? 'Python' : 'TypeScript'} hint="Same rules in both; Python is used when online" />
        </div>
      )}

      <Tabs defaultValue="import">
        <TabsList>
          <TabsTrigger value="import">Import listings</TabsTrigger>
          <TabsTrigger value="try">Try a title</TabsTrigger>
          <TabsTrigger value="history">Match history</TabsTrigger>
        </TabsList>

        <TabsContent value="import">
          <Card>
            <CardHeader><CardTitle>Import store listings (CSV)</CardTitle><CardDescription>Columns: title, brand, gtin, category, pack, store, price. Stores and categories must be active master data. New products need a category and a brand.</CardDescription></CardHeader>
            <CardContent className="space-y-3">
              <Textarea rows={6} className="font-mono text-xs" value={csv} onChange={(e) => setCsv(e.target.value)} />
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" asChild>
                  <label className="cursor-pointer"><FileUp /> Choose CSV<input type="file" accept=".csv,text/csv" className="hidden" onChange={async (e) => e.target.files?.[0] && setCsv(await readFileText(e.target.files[0]))} /></label>
                </Button>
                <Button size="sm" onClick={runImport} disabled={busy}><GitMerge /> Import and match</Button>
              </div>
              {report && (
                <div className="overflow-hidden rounded-lg border border-border">
                  <Table>
                    <THead><TR className="hover:bg-transparent"><TH>Line</TH><TH>Listing</TH><TH>Result</TH><TH>Product</TH><TH>Why</TH></TR></THead>
                    <TBody className="text-[13px]">
                      {report.results.map((r: any) => (
                        <TR key={r.line}>
                          <TD className="tabular">{r.line}</TD>
                          <TD>{r.title}</TD>
                          <TD><Badge tone={statusTone[r.status] ?? 'outline'}>{r.status.replace('_', ' ')}</Badge></TD>
                          <TD>{r.product ?? '—'}</TD>
                          <TD className="text-xs text-muted-foreground">{r.message}</TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                </div>
              )}
              {report?.summary.pendingReview > 0 && <Notice>{report.summary.pendingReview} unclear match(es) are waiting in the <button className="underline" onClick={onOpenModeration}>moderation console</button>.</Notice>}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="try">
          <Card>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-[1fr_160px_170px_auto] sm:items-end">
                <Field label="Listing title"><Input value={preview.title} onChange={(e) => setPreview({ ...preview, title: e.target.value })} /></Field>
                <Field label="Brand"><Input value={preview.brand} onChange={(e) => setPreview({ ...preview, brand: e.target.value })} /></Field>
                <Field label="GTIN (optional)"><Input value={preview.gtin} onChange={(e) => setPreview({ ...preview, gtin: e.target.value })} /></Field>
                <Button onClick={runPreview}><Search /> Match</Button>
              </div>
              {result && (
                <>
                  <Notice tone={result.decision === 'auto' ? 'success' : result.decision === 'review' ? 'warning' : 'neutral'} icon={Target}>
                    {result.decision === 'auto' ? 'Auto-match' : result.decision === 'review' ? 'Moderator review' : 'New product'}{' '}
                    {result.method === 'gtin' ? 'by exact GTIN' : result.score !== null ? `(similarity ${result.score})` : ''}
                    {result.match && <> → <span className="font-medium">{result.match.title}</span></>}
                    {result.breakdown && <div className="tabular text-xs">title {result.breakdown.title} × 0.5 + brand {result.breakdown.brand} × 0.2 + specs {result.breakdown.specs} × 0.3{result.breakdown.modelConflict ? ', × 0.7 for a model-code conflict' : ''}</div>}
                  </Notice>
                  <div className="overflow-hidden rounded-lg border border-border">
                    <Table>
                      <THead><TR className="hover:bg-transparent"><TH>Closest catalog entries</TH><TH>Brand</TH><TH className="text-right">Similarity</TH></TR></THead>
                      <TBody className="text-[13px]">
                        {result.alternatives.map((a: any) => (
                          <TR key={a.variantId}><TD>{a.title}</TD><TD>{a.brand}</TD><TD className="tabular text-right">{a.score}</TD></TR>
                        ))}
                      </TBody>
                    </Table>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="history">
          <div className="mb-3">
            <Select className="w-52" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All results</option>
              {Object.keys(statusTone).map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
            </Select>
          </div>
          <Card className="overflow-hidden">
            {candidates.data?.length === 0 ? (
              <EmptyState icon={GitMerge} title="No imported listings yet" />
            ) : (
              <Table wrapperClassName="max-h-[560px]">
                <THead><TR className="hover:bg-transparent"><TH>Listing</TH><TH>Store</TH><TH className="text-right">Price</TH><TH>Method</TH><TH className="text-right">Score</TH><TH>Status</TH><TH>Catalog product</TH></TR></THead>
                <TBody className="text-[13px]">
                  {(candidates.data ?? []).map((c) => (
                    <TR key={c.id}>
                      <TD className="max-w-xs">{c.title}<div className="text-xs text-muted-foreground">{c.brand}{c.gtin ? ` · GTIN ${c.gtin}` : ''}</div></TD>
                      <TD>{c.store ?? '—'}</TD>
                      <TD className="tabular text-right">{taka(c.price)}</TD>
                      <TD className="uppercase text-xs">{c.method}</TD>
                      <TD className="tabular text-right">{c.score ?? '—'}</TD>
                      <TD><Badge tone={statusTone[c.status] ?? 'outline'}>{c.status.replace('_', ' ')}</Badge></TD>
                      <TD>{c.result?.title ?? c.suggested?.title ?? '—'}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
