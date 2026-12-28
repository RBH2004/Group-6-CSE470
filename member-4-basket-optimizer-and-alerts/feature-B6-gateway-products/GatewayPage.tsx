import { useState, type FormEvent } from 'react';
import { ArrowRight, Download, Lock, Route, Trash2, Upload } from 'lucide-react';
import { api, jsonBody } from '@/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox, Field, Input, Select } from '@/components/ui/form';
import { EmptyState, Notice, PageHeader } from '@/components/ui/misc';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { downloadCsv, fmtDate, isBrandAdmin, KpiCard, LoadError, num, ReadOnlyNotice, readFileText, useApi, type BrandPageProps } from './shared';

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

/** SHA-256 in the browser, so raw customer ids never leave this computer. */
async function sha256(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text.trim().toLowerCase()));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Replaces the customer_id column of a simple CSV with its SHA-256 hash (already-hashed values are kept). */
async function hashCustomerIds(csv: string) {
  const lines = csv.split(/\r?\n/);
  const header = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const col = header.indexOf('customer_id');
  if (col < 0) return csv;
  const out = [lines[0]];
  for (const line of lines.slice(1)) {
    if (!line.trim()) continue;
    const cells = line.split(',');
    const id = (cells[col] ?? '').trim();
    if (id && !/^[0-9a-f]{64}$/i.test(id)) cells[col] = await sha256(id);
    out.push(cells.join(','));
  }
  return out.join('\n');
}

/**
 * B6: which products start customer journeys.
 * Score = share of first purchases × 90-day repeat rate × normalised average follow-on spend.
 */
export function GatewayPage({ me, flash }: BrandPageProps) {
  const uploads = useApi<any[]>('/api/brand/gateway/uploads');
  const [uploadId, setUploadId] = useState('');
  const scores = useApi<any>(`/api/brand/gateway${uploadId ? `?uploadId=${uploadId}` : ''}`);
  const [file, setFile] = useState<File | null>(null);
  const [hashHere, setHashHere] = useState(true);
  const [rejected, setRejected] = useState<any[] | null>(null);
  const [busy, setBusy] = useState(false);
  const admin = isBrandAdmin(me);

  const upload = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    let csv = await readFileText(file);
    if (hashHere) csv = await hashCustomerIds(csv);
    const { ok, data, error } = await api('/api/brand/gateway/uploads', jsonBody('POST', { fileName: file.name, csv }));
    setBusy(false);
    if (!ok) return flash('danger', error);
    flash('success', `${data.upload.acceptedRows} orders imported, ${data.upload.rejectedRows} rejected.`);
    setRejected(data.rejected);
    setFile(null);
    uploads.reload();
    scores.reload();
  };
  const remove = async (id: number) => {
    const { ok, error } = await api(`/api/brand/gateway/uploads/${id}`, { method: 'DELETE' });
    flash(ok ? 'success' : 'danger', ok ? 'Upload and its orders deleted.' : error);
    if (ok) {
      if (String(id) === uploadId) setUploadId('');
      uploads.reload();
      scores.reload();
    }
  };

  const top = scores.data?.top ?? [];
  const maxScore = Math.max(...top.map((t: any) => t.score), 0.0001);

  return (
    <div>
      <PageHeader
        title="Gateway products"
        description="The products customers buy first and then come back for more. Score = first-purchase share × 90-day repeat rate × normalised follow-on spend."
        actions={
          <Select value={uploadId} onChange={(e) => setUploadId(e.target.value)} className="w-64">
            <option value="">All uploaded orders</option>
            {(uploads.data ?? []).map((u) => <option key={u.id} value={u.id}>{u.fileName}</option>)}
          </Select>
        }
      />
      <ReadOnlyNotice me={me} what="order uploads" />
      <LoadError error={scores.error} />

      {scores.data && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard label="Orders analysed" value={num(scores.data.summary.orders)} />
          <KpiCard label="Customers" value={num(scores.data.summary.customers)} hint="hashed ids only" />
          <KpiCard label="Period" value={<span className="text-base">{scores.data.summary.from ? `${fmtDate(scores.data.summary.from)} – ${fmtDate(scores.data.summary.to)}` : '—'}</span>} />
          <KpiCard label="Repeat window" value={`${scores.data.summary.repeatWindowDays} days`} />
        </div>
      )}

      <Card className="mb-6">
        <CardHeader>
          <CardTitle>Top 10 gateway products</CardTitle>
          <CardDescription>“Leads to” shows the most common next products bought by the same customers.</CardDescription>
        </CardHeader>
        <CardContent className="px-2 pb-2">
          {top.length === 0 ? (
            <EmptyState icon={Route} title="No orders yet" description="Upload an orders CSV to see your gateway products." />
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>#</TH>
                  <TH>Product</TH>
                  <TH className="text-right">First purchases</TH>
                  <TH className="text-right">Repeat rate</TH>
                  <TH className="text-right">Avg. follow-on spend</TH>
                  <TH className="w-40">Score</TH>
                  <TH>Leads to</TH>
                </TR>
              </THead>
              <TBody>
                {top.map((t: any) => (
                  <TR key={t.productId}>
                    <TD className="tabular text-muted-foreground">{t.rank}</TD>
                    <TD className="text-[13px] font-medium">{t.productName}</TD>
                    <TD className="tabular text-right">{pct(t.firstPurchaseShare)} <span className="text-xs text-muted-foreground">({t.firstBuyers})</span></TD>
                    <TD className="tabular text-right">{pct(t.repeatRate)}</TD>
                    <TD className="tabular text-right">৳{num(t.avgFollowOnSpend)}</TD>
                    <TD>
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                          <div className="h-full rounded-full bg-zinc-900" style={{ width: `${(t.score / maxScore) * 100}%` }} />
                        </div>
                        <span className="tabular w-12 text-right text-xs">{t.score.toFixed(3)}</span>
                      </div>
                    </TD>
                    <TD className="text-xs text-muted-foreground">
                      {t.paths.slice(0, 2).map((p: any) => (
                        <div key={p.toProductId} className="flex items-center gap-1 whitespace-nowrap">
                          <ArrowRight className="size-3" /> {p.toProductName} ({p.customers})
                        </div>
                      ))}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Card>
          <CardHeader>
            <CardTitle>Upload anonymised orders</CardTitle>
            <CardDescription>
              Columns: <code>customer_id, sku, date, amount, quantity</code>. customer_id must be a SHA-256 hash. The server hashes it again with a secret before saving, so no raw id is ever stored.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {admin ? (
              <form onSubmit={upload} className="space-y-3">
                <div className="flex flex-wrap items-end gap-3">
                  <Field label="Orders CSV" className="min-w-64 flex-1">
                    <Input type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                  </Field>
                  <Button type="submit" disabled={!file || busy}><Upload /> {busy ? 'Uploading…' : 'Upload'}</Button>
                  <Button type="button" variant="outline" onClick={() => downloadCsv('/api/brand/gateway/sample.csv', 'gateway-orders-sample.csv', flash)}><Download /> Sample</Button>
                </div>
                <Checkbox label="Hash raw customer ids in my browser before sending" checked={hashHere} onChange={(e) => setHashHere(e.target.checked)} />
              </form>
            ) : (
              <p className="text-sm text-muted-foreground">Only the Brand Admin can upload orders.</p>
            )}
            {rejected && rejected.length > 0 && (
              <Notice tone="warning">
                <div className="mb-1 font-medium">{rejected.length} row(s) rejected</div>
                <ul className="max-h-40 space-y-0.5 overflow-y-auto text-xs">
                  {rejected.slice(0, 50).map((r: any) => <li key={r.line}>Line {r.line}: {r.reason}</li>)}
                </ul>
              </Notice>
            )}
            <Notice icon={Lock}>Order data is only used for this brand's analysis and is never shown to anyone else.</Notice>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Uploads</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {(uploads.data ?? []).length === 0 && <p className="text-sm text-muted-foreground">No uploads yet.</p>}
            {(uploads.data ?? []).map((u) => (
              <div key={u.id} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2">
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-medium">{u.fileName}</div>
                  <div className="text-xs text-muted-foreground">{fmtDate(u.createdAt)} · {u.acceptedRows} rows · {u.rejectedRows} rejected</div>
                </div>
                {admin && <Button variant="ghost" size="icon-sm" onClick={() => remove(u.id)} aria-label="Delete upload"><Trash2 /></Button>}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
