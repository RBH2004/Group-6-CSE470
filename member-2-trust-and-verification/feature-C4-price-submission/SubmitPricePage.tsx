import { useEffect, useState, type FormEvent } from 'react';
import { FilePlus2, Inbox, Paperclip, Upload } from 'lucide-react';
import { api, type Flash, type Me } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Input, Select } from '@/components/ui/form';
import { EmptyState, PageHeader } from '@/components/ui/misc';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { SignInPrompt } from './SignInPrompt';

interface FormOptions {
  variants: Array<{ id: number; productId: number; label: string; brand: string }>;
  stores: Array<{ id: number; name: string; channel: string; region: string }>;
}

const todayIso = () => new Date().toISOString().slice(0, 10);

export const submissionTone = (status: string) => (status === 'Verified' ? 'success' : status === 'Rejected' ? 'danger' : 'warning');

/** Report an observed price with a photo or receipt (multipart upload). */
export function SubmitPricePage({ me, flash, onSignIn }: { me: Me | null; flash: Flash; onSignIn: () => void }) {
  const [formOptions, setFormOptions] = useState<FormOptions>({ variants: [], stores: [] });
  const [variantFilter, setVariantFilter] = useState('');
  const [variantId, setVariantId] = useState(0);
  const [storeId, setStoreId] = useState(0);
  const [price, setPrice] = useState(0);
  const [date, setDate] = useState(todayIso());
  const [evidenceKind, setEvidenceKind] = useState<'photo' | 'receipt'>('receipt');
  const [files, setFiles] = useState<FileList | null>(null);
  const [note, setNote] = useState('');
  const [fileInputKey, setFileInputKey] = useState(0);
  const [mine, setMine] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);

  const fetchMine = async () => {
    const { ok, data } = await api<any[]>('/api/submissions');
    if (ok) setMine(data);
  };

  useEffect(() => {
    if (!me) return;
    api<FormOptions>('/api/submissions/form-options').then(({ ok, data }) => {
      if (!ok) return;
      setFormOptions(data);
      if (data.variants[0]) setVariantId((v) => v || data.variants[0].id);
      if (data.stores[0]) setStoreId((s) => s || data.stores[0].id);
    });
    fetchMine();
  }, [me?.id]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const form = new FormData();
    form.append('variantId', String(variantId));
    form.append('storeId', String(storeId));
    form.append('price', String(price));
    form.append('observedAt', date);
    form.append('evidenceKind', evidenceKind);
    if (note.trim()) form.append('note', note.trim());
    Array.from(files ?? []).forEach((file) => form.append('evidence', file));
    setBusy(true);
    try {
      const { ok, data, error } = await api('/api/submissions', { method: 'POST', body: form });
      if (ok) {
        flash(data.flagged ? 'info' : 'success', data.message);
        setFiles(null);
        setFileInputKey((k) => k + 1);
        setNote('');
        fetchMine();
      } else {
        flash('danger', error);
      }
    } catch {
      flash('danger', 'Error connecting to submission service.');
    }
    setBusy(false);
  };

  const filtered = formOptions.variants.filter((v) => v.label.toLowerCase().includes(variantFilter.toLowerCase())).slice(0, 150);

  return (
    <div>
      <PageHeader
        title="Submit a price"
        description="Saw a price in a shop or online? Report it with a shelf photo or receipt. The community verifies it before it counts."
      />

      {!me ? (
        <SignInPrompt icon={FilePlus2} text="Sign in to submit prices." onSignIn={onSignIn} />
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <Card className="self-start">
            <CardHeader>
              <CardTitle>New observation</CardTitle>
              <CardDescription>One report per product and store every 24 hours. Prices more than 60% from the verified median go to a moderator first.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={submit} className="space-y-4">
                <Field label="Product">
                  <Input
                    placeholder="Filter products, e.g. Galaxy, rice, oil"
                    value={variantFilter}
                    onChange={(e) => {
                      setVariantFilter(e.target.value);
                      const first = formOptions.variants.find((v) => v.label.toLowerCase().includes(e.target.value.toLowerCase()));
                      if (first) setVariantId(first.id);
                    }}
                  />
                  <Select value={variantId} onChange={(e) => setVariantId(Number(e.target.value))} required>
                    {filtered.map((v) => (
                      <option key={v.id} value={v.id}>{v.label}</option>
                    ))}
                  </Select>
                </Field>

                <Field label="Store">
                  <Select value={storeId} onChange={(e) => setStoreId(Number(e.target.value))} required>
                    {formOptions.stores.map((s) => (
                      <option key={s.id} value={s.id}>{s.name} · {s.channel}, {s.region}</option>
                    ))}
                  </Select>
                </Field>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Price (BDT)">
                    <div className="relative">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">৳</span>
                      <Input type="number" min={1} step="0.01" className="pl-7 tabular" value={price || ''} onChange={(e) => setPrice(Number(e.target.value))} required />
                    </div>
                  </Field>
                  <Field label="Date seen">
                    <Input type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} required />
                  </Field>
                </div>

                <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
                  <Field label="Evidence type">
                    <Select value={evidenceKind} onChange={(e) => setEvidenceKind(e.target.value as 'photo' | 'receipt')}>
                      <option value="receipt">Receipt</option>
                      <option value="photo">Shelf photo</option>
                    </Select>
                  </Field>
                  <Field label="Files" hint="1–3 files · JPEG, PNG, WEBP or PDF · max 5 MB each">
                    <Input key={fileInputKey} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple required onChange={(e) => setFiles(e.target.files)} />
                  </Field>
                </div>

                <Field label="Note (optional)">
                  <Input maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. price on the shelf label, Gulshan branch" />
                </Field>

                <Button type="submit" className="w-full" disabled={busy}>
                  <Upload /> Submit observation
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="self-start overflow-hidden">
            <CardHeader className="pb-4">
              <CardTitle>My submissions</CardTitle>
              <CardDescription>{mine.length} report{mine.length === 1 ? '' : 's'}</CardDescription>
            </CardHeader>
            {mine.length === 0 ? (
              <EmptyState icon={Inbox} title="No submissions yet" description="Your reports and their verification status will appear here." />
            ) : (
              <Table wrapperClassName="max-h-[640px] border-t border-border">
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>Product</TH>
                    <TH>Store</TH>
                    <TH className="text-right">Price</TH>
                    <TH>Score</TH>
                    <TH>Status</TH>
                  </TR>
                </THead>
                <TBody>
                  {mine.map((s) => (
                    <TR key={s.id}>
                      <TD>
                        <div className="font-medium">{s.productName}</div>
                        <div className="text-xs text-muted-foreground">#{s.id} · {s.variantLabel} · {s.date}</div>
                      </TD>
                      <TD className="text-[13px]">{s.store}</TD>
                      <TD className="tabular text-right font-medium">৳{s.price?.toLocaleString()}</TD>
                      <TD className="tabular whitespace-nowrap text-xs text-muted-foreground">
                        {Number(s.confirmScore).toFixed(1)} / {s.threshold}
                        <div>{s.disputeCount} dispute{s.disputeCount === 1 ? '' : 's'}</div>
                      </TD>
                      <TD>
                        <Badge tone={submissionTone(s.status)} title={s.flagReason ?? ''}>
                          {s.status === 'UnderReview' ? 'Under review' : s.status}
                        </Badge>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

export function EvidenceLinks({ evidence, compact }: { evidence?: any[]; compact?: boolean }) {
  if (!evidence?.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {evidence.map((ev) => (
        <a
          key={ev.id}
          href={ev.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex max-w-[220px] items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 text-xs text-zinc-700 transition-colors hover:bg-muted"
        >
          <Paperclip className="size-3 shrink-0 text-muted-foreground" />
          <span className="truncate">{compact ? ev.kind : `${ev.kind} · ${ev.originalName}`}</span>
        </a>
      ))}
    </div>
  );
}
