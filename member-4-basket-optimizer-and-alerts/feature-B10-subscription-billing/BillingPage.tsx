import { useState, type FormEvent } from 'react';
import { Check, CreditCard, FileText, Printer, Receipt } from 'lucide-react';
import { api, jsonBody, taka } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/form';
import { EmptyState, Notice, PageHeader, Progress } from '@/components/ui/misc';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { fmtDate, isBrandAdmin, LoadError, ReadOnlyNotice, useApi, type BrandPageProps } from './shared';

const kb = (bytes: number) => (bytes >= 1024 * 1024 ? `${bytes / 1024 / 1024} MB` : `${Math.round(bytes / 1024)} KB`);

/**
 * B10: Free and Pro plans. Limits are enforced on the server; the plan only changes after a
 * successful sandbox payment, a failed one leaves it as it was, and each payment gets an invoice.
 */
export function BillingPage({ me, flash }: BrandPageProps) {
  const { data, error, reload } = useApi<any>('/api/brand/billing');
  const admin = isBrandAdmin(me);
  const [paying, setPaying] = useState(false);
  const [card, setCard] = useState({ cardNumber: '', expiry: '', cvc: '', cardholder: '' });
  const [busy, setBusy] = useState(false);
  const [invoice, setInvoice] = useState<any | null>(null);

  const upgrade = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const { ok, data: res, error: err } = await api('/api/brand/billing/upgrade', jsonBody('POST', { planCode: 'pro', ...card }));
    setBusy(false);
    reload();
    if (!ok) return flash('danger', err);
    flash('success', res.message);
    setPaying(false);
    setCard({ cardNumber: '', expiry: '', cvc: '', cardholder: '' });
    setInvoice(res.invoice);
  };
  const downgrade = async () => {
    const { ok, data: res, error: err } = await api('/api/brand/billing/downgrade', { method: 'POST' });
    flash(ok ? 'success' : 'danger', ok ? res.message : err);
    reload();
  };
  const openInvoice = async (id: number) => {
    const { ok, data: res } = await api(`/api/brand/billing/invoices/${id}`);
    if (ok) setInvoice(res);
  };

  if (!data) return <LoadError error={error} />;
  const u = data.usage;

  return (
    <div>
      <PageHeader title="Plan & billing" description="Payments run in a sandbox: no real money moves. Only the last 4 card digits are stored." />
      <ReadOnlyNotice me={me} what="the plan" />

      <div className="mb-6 grid gap-4 md:grid-cols-2">
        {data.plans.map((p: any) => {
          const current = p.code === data.current.code;
          return (
            <Card key={p.code} className={cn('flex flex-col', current && 'border-zinc-900/40 ring-1 ring-zinc-900/10')}>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle>{p.name}</CardTitle>
                  {current && <Badge tone="solid">Current plan</Badge>}
                </div>
                <CardDescription>{p.description}</CardDescription>
              </CardHeader>
              <CardContent className="flex-1 space-y-3">
                <div className="tabular text-3xl font-semibold tracking-tight">{p.priceMonthly ? taka(p.priceMonthly) : '৳0'}<span className="text-sm font-normal text-muted-foreground"> / month</span></div>
                <ul className="space-y-1.5 text-[13px]">
                  <li className="flex items-center gap-2"><Check className="size-3.5 text-zinc-500" /> {p.maxCompetitors} tracked competitors</li>
                  <li className="flex items-center gap-2"><Check className="size-3.5 text-zinc-500" /> CSV uploads up to {p.maxUploadRows.toLocaleString()} rows / {kb(p.maxUploadBytes)}</li>
                  <li className="flex items-center gap-2"><Check className="size-3.5 text-zinc-500" /> {p.monthlyExports} report exports per month</li>
                </ul>
                {current && data.current.currentPeriodEnd && <p className="text-xs text-muted-foreground">Paid until {fmtDate(data.current.currentPeriodEnd)}</p>}
              </CardContent>
              {admin && !current && (
                <CardFooter>
                  {p.priceMonthly > 0 ? (
                    <Button className="w-full" onClick={() => setPaying(true)}><CreditCard /> Upgrade to {p.name}</Button>
                  ) : (
                    <Button variant="outline" className="w-full" onClick={downgrade}>Switch to {p.name}</Button>
                  )}
                </CardFooter>
              )}
            </Card>
          );
        })}
      </div>

      <Card className="mb-6">
        <CardHeader>
          <CardTitle>Usage on the {data.current.name} plan</CardTitle>
          <CardDescription>The server refuses anything over these limits.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5 md:grid-cols-3">
          <UsageRow label="Tracked competitors" used={u.trackedCompetitors.used} limit={u.trackedCompetitors.limit} />
          <UsageRow label="Exports this month" used={u.exportsThisMonth.used} limit={u.exportsThisMonth.limit} />
          <div>
            <div className="mb-1 text-[13px]">Upload size</div>
            <div className="text-xs text-muted-foreground">Up to {u.uploadRows.limit.toLocaleString()} rows and {kb(u.uploadSize.limit)} per CSV</div>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Invoices</CardTitle></CardHeader>
          <CardContent className="px-2 pb-2">
            {data.invoices.length === 0 ? (
              <EmptyState icon={Receipt} title="No invoices yet" description="An invoice is created for every successful payment." className="py-6" />
            ) : (
              <Table>
                <THead><TR><TH>Number</TH><TH>Issued</TH><TH className="text-right">Amount</TH><TH /></TR></THead>
                <TBody>
                  {data.invoices.map((i: any) => (
                    <TR key={i.id}>
                      <TD className="font-mono text-xs">{i.number}</TD>
                      <TD className="text-[13px] text-muted-foreground">{fmtDate(i.issuedAt)}</TD>
                      <TD className="tabular text-right">{taka(i.amount)}</TD>
                      <TD className="text-right"><Button variant="ghost" size="xs" onClick={() => openInvoice(i.id)}><FileText /> View</Button></TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Payment attempts</CardTitle></CardHeader>
          <CardContent className="px-2 pb-2">
            {data.payments.length === 0 ? (
              <EmptyState title="No payments yet" className="py-6" />
            ) : (
              <Table>
                <THead><TR><TH>Date</TH><TH>Card</TH><TH className="text-right">Amount</TH><TH>Result</TH></TR></THead>
                <TBody>
                  {data.payments.map((p: any) => (
                    <TR key={p.id}>
                      <TD className="whitespace-nowrap text-[13px] text-muted-foreground">{new Date(p.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</TD>
                      <TD className="whitespace-nowrap font-mono text-xs">•••• {p.cardLast4}</TD>
                      <TD className="tabular text-right">{taka(p.amount)}</TD>
                      <TD>
                        <Badge tone={p.status === 'succeeded' ? 'success' : 'danger'} title={p.failureReason ?? undefined}>{p.status === 'succeeded' ? 'Paid' : 'Failed'}</Badge>
                        {p.failureReason && <span className="ml-1.5 text-xs text-muted-foreground">{p.failureReason}</span>}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={paying} onOpenChange={setPaying}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Upgrade to Pro · {taka(data.plans.find((p: any) => p.code === 'pro')?.priceMonthly)} / month</DialogTitle>
            <DialogDescription>Sandbox payment. Your plan changes only if the payment succeeds.</DialogDescription>
          </DialogHeader>
          <form onSubmit={upgrade} className="grid gap-3">
            <Field label="Card number"><Input required inputMode="numeric" value={card.cardNumber} onChange={(e) => setCard({ ...card, cardNumber: e.target.value })} placeholder="4242 4242 4242 4242" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Expiry (MM/YY)"><Input required value={card.expiry} onChange={(e) => setCard({ ...card, expiry: e.target.value })} placeholder="12/29" /></Field>
              <Field label="CVC"><Input required inputMode="numeric" value={card.cvc} onChange={(e) => setCard({ ...card, cvc: e.target.value })} placeholder="123" /></Field>
            </div>
            <Field label="Name on card"><Input required value={card.cardholder} onChange={(e) => setCard({ ...card, cardholder: e.target.value })} /></Field>
            <Notice>
              <div className="mb-1 font-medium">Sandbox test cards</div>
              {data.sandboxCards.map((c: any) => (
                <button key={c.number} type="button" className="block cursor-pointer font-mono text-xs hover:underline" onClick={() => setCard({ ...card, cardNumber: c.number })}>
                  {c.number} → {c.result}
                </button>
              ))}
            </Notice>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPaying(false)}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? 'Processing…' : 'Pay and upgrade'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!invoice} onOpenChange={(o) => !o && setInvoice(null)}>
        <DialogContent className="max-w-lg">
          {invoice && (
            <div id="invoice" className="space-y-4">
              <DialogHeader>
                <DialogTitle>Invoice {invoice.number}</DialogTitle>
                <DialogDescription>BrandTruth · issued {fmtDate(invoice.issuedAt)}</DialogDescription>
              </DialogHeader>
              <dl className="grid grid-cols-[120px_1fr] gap-y-1.5 text-[13px]">
                <dt className="text-muted-foreground">Billed to</dt><dd>{invoice.billedTo}</dd>
                <dt className="text-muted-foreground">Description</dt><dd>{invoice.description}</dd>
                <dt className="text-muted-foreground">Period</dt><dd>{fmtDate(invoice.periodStart)} – {fmtDate(invoice.periodEnd)}</dd>
                {invoice.payment && (<><dt className="text-muted-foreground">Paid with</dt><dd>Card •••• {invoice.payment.cardLast4} · ref {invoice.payment.reference}</dd></>)}
              </dl>
              <div className="flex items-center justify-between border-t border-border pt-3">
                <span className="text-sm font-medium">Total paid</span>
                <span className="tabular text-xl font-semibold">{taka(invoice.amount)}</span>
              </div>
              <DialogFooter><Button variant="outline" onClick={() => window.print()}><Printer /> Print</Button></DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function UsageRow({ label, used, limit }: { label: string; used: number; limit: number }) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-[13px]">
        <span>{label}</span>
        <span className={cn('tabular', used >= limit && 'font-semibold text-red-600')}>{used} / {limit}</span>
      </div>
      <Progress value={(used / limit) * 100} />
    </div>
  );
}
