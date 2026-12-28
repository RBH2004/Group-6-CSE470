import { useEffect, useState } from 'react';
import { MessageSquareText, Send, Star, CircleCheck, TimerReset } from 'lucide-react';
import { api, isModeratorRole, jsonBody, type Flash, type Me, isBrandRole } from '../api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, Textarea } from '@/components/ui/form';
import { EmptyState, PageHeader } from '@/components/ui/misc';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { SignInPrompt } from '@/pages/SignInPrompt';
import { cn } from '@/lib/utils';

interface ConcernView {
  id: number;
  customerLabel: string;
  customerName?: string | null;
  productName: string;
  brand: string;
  type: string;
  message: string;
  status: 'Open' | 'Responded' | 'Resolved' | 'Escalated';
  replyRating: number | null;
  createdAt: string;
  escalatesAt: string | null;
}

interface Thread {
  concern: ConcernView;
  messages: Array<{ id: number; author: string; body: string; time: string }>;
}

const statusTone = { Open: 'warning', Responded: 'info', Resolved: 'success', Escalated: 'danger' } as const;

/**
 * Concern threads. The same screen serves three roles:
 * customers see their own concerns, brand accounts see their brand's (customer masked),
 * moderators see everything and the escalated ones.
 */
export function ConcernsView({ me, flash, onSignIn }: { me: Me | null; flash: Flash; onSignIn?: () => void }) {
  const [concerns, setConcerns] = useState<ConcernView[]>([]);
  const [status, setStatus] = useState('');
  const [thread, setThread] = useState<Thread | null>(null);
  const [reply, setReply] = useState('');
  const [insights, setInsights] = useState<any>(null);

  useEffect(() => {
    if (isBrandRole(me)) api('/api/reviews/insights').then(({ ok, data }) => ok && setInsights(data));
  }, [me?.id]);

  const load = async () => {
    if (!me) return;
    const { ok, data } = await api<ConcernView[]>(`/api/concerns${status ? `?status=${status}` : ''}`);
    if (ok) setConcerns(data);
  };

  const open = async (id: number) => {
    const { ok, data, error } = await api<Thread>(`/api/concerns/${id}`);
    if (ok) setThread(data);
    else flash('danger', error);
  };

  useEffect(() => {
    load();
  }, [me?.id, status]);

  const act = async (url: string, init: RequestInit, message: string) => {
    if (!thread) return;
    const { ok, error } = await api(url, init);
    flash(ok ? 'success' : 'danger', ok ? message : error);
    if (ok) {
      setReply('');
      open(thread.concern.id);
      load();
    }
  };

  const runEscalation = async () => {
    const { ok, data, error } = await api('/api/concerns/run-escalation', { method: 'POST' });
    flash(ok ? 'info' : 'danger', ok ? `${data.escalated} concern(s) escalated.` : error);
    load();
  };

  if (!me) return <SignInPrompt icon={MessageSquareText} text="Sign in to see concerns" description="Customers raise a concern from any product page. Brands reply here." onSignIn={onSignIn} />;

  const isOwner = me.role === 'customer';
  const c = thread?.concern;

  return (
    <div>
      <PageHeader
        title="Concerns"
        description={
          isBrandRole(me)
            ? 'Concerns about your brand. Customer names and contact details are hidden.'
            : isModeratorRole(me)
              ? 'All concerns. Open concerns with no brand reply for 5 days are escalated to you.'
              : 'Your concerns. The brand sees an anonymous label, never your name.'
        }
        actions={
          <>
            <Select className="w-40" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              {['Open', 'Responded', 'Escalated', 'Resolved'].map((s) => <option key={s}>{s}</option>)}
            </Select>
            {isModeratorRole(me) && <Button variant="outline" onClick={runEscalation}><TimerReset /> Run escalation</Button>}
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <Card className="self-start overflow-hidden">
          {concerns.length === 0 ? (
            <EmptyState icon={MessageSquareText} title="No concerns here" />
          ) : (
            <ul className="max-h-[calc(100vh-14rem)] divide-y divide-border overflow-y-auto">
              {concerns.map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => open(item.id)} className={cn('relative w-full cursor-pointer px-4 py-3 text-left transition-colors', c?.id === item.id ? 'bg-muted' : 'hover:bg-zinc-50')}>
                    {c?.id === item.id && <span className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-zinc-900" />}
                    <div className="flex items-start justify-between gap-2">
                      <span className="truncate text-[13.5px] font-medium">{item.productName}</span>
                      <Badge tone={statusTone[item.status]}>{item.status}</Badge>
                    </div>
                    <div className="mt-0.5 text-xs capitalize text-muted-foreground">#{item.id} · {item.type}</div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {item.customerLabel}{item.customerName ? ` (${item.customerName})` : ''} · {new Date(item.createdAt).toLocaleDateString()}
                    </div>
                    {item.escalatesAt && <div className="mt-1 text-[11px] text-amber-700">Escalates {new Date(item.escalatesAt).toLocaleDateString()} if no reply</div>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="self-start">
          {thread && c ? (
            <>
              <CardHeader className="border-b border-border pb-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <CardTitle>{c.productName}</CardTitle>
                    <CardDescription className="capitalize">#{c.id} · {c.brand} · {c.type}</CardDescription>
                  </div>
                  <Badge tone={statusTone[c.status]}>{c.status}</Badge>
                </div>
                {c.replyRating ? <div className="mt-1 text-xs text-muted-foreground">Customer rated the reply {c.replyRating}/5</div> : null}
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-3">
                  {thread.messages.map((m) => {
                    const brand = m.author.startsWith('Brand') && !m.author.startsWith('BrandTruth');
                    const system = m.author.startsWith('BrandTruth');
                    return (
                      <div key={m.id} className={cn('flex', brand ? 'justify-end' : 'justify-start')}>
                        <div className={cn('max-w-[85%] rounded-2xl px-3.5 py-2.5', brand ? 'rounded-br-md bg-zinc-900 text-white' : system ? 'border border-amber-200 bg-amber-50 text-amber-900' : 'rounded-bl-md bg-muted')}>
                          <div className={cn('mb-0.5 text-[11px]', brand ? 'text-zinc-400' : 'text-muted-foreground')}>{m.author} · {new Date(m.time).toLocaleString()}</div>
                          <div className="text-[13.5px]">{m.body}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {me.role === 'brand_analyst' && c.status !== 'Resolved' ? (
                  <p className="rounded-xl border border-border bg-muted/60 px-3 py-2 text-[13px] text-muted-foreground">Brand Analysts can read concerns. Only the Brand Admin can reply.</p>
                ) : c.status !== 'Resolved' ? (
                  <div className="rounded-xl border border-border p-2">
                    <Textarea rows={2} className="border-0 shadow-none focus:ring-0" placeholder="Write a reply…" value={reply} onChange={(e) => setReply(e.target.value)} />
                    <div className="flex justify-end gap-2">
                      {!isBrandRole(me) && (
                        <Button variant="outline" size="sm" onClick={() => act(`/api/concerns/${c.id}/resolve`, { method: 'POST' }, 'Concern resolved.')}><CircleCheck /> Mark resolved</Button>
                      )}
                      <Button size="sm" onClick={() => act(`/api/concerns/${c.id}/messages`, jsonBody('POST', { body: reply }), 'Reply sent.')}><Send /> Send</Button>
                    </div>
                  </div>
                ) : (
                  <p className="text-center text-[13px] text-muted-foreground">This concern is resolved.</p>
                )}

                {isOwner && c.status !== 'Open' && (
                  <div className="flex items-center justify-between rounded-lg bg-background px-3 py-2 text-[13px]">
                    <span>Rate the brand's reply</span>
                    <div className="flex">
                      {[1, 2, 3, 4, 5].map((r) => (
                        <button key={r} type="button" aria-label={`${r} stars`} className="cursor-pointer p-0.5" onClick={() => act(`/api/concerns/${c.id}/rating`, jsonBody('POST', { rating: r }), 'Thanks for rating the reply.')}>
                          <Star className={cn('size-5', (c.replyRating ?? 0) >= r ? 'fill-zinc-900 text-zinc-900' : 'text-zinc-300')} />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </>
          ) : (
            <EmptyState icon={MessageSquareText} title="Select a concern" description="Choose a concern on the left to read the conversation." className="py-20" />
          )}
        </Card>
      </div>

      {insights && (
        <Card className="mt-6 overflow-hidden">
          <CardHeader className="pb-4">
            <CardTitle>Review sentiment for your products</CardTitle>
            <CardDescription>
              Anonymous. {insights.totals.positive} positive · {insights.totals.neutral} neutral · {insights.totals.negative} negative. Labels come from the Python Naive Bayes model.
            </CardDescription>
          </CardHeader>
          <Table wrapperClassName="border-t border-border">
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Product</TH>
                <TH className="text-right">Reviews</TH>
                <TH className="text-right">Average</TH>
                <TH className="text-right">Positive</TH>
                <TH className="text-right">Neutral</TH>
                <TH className="text-right">Negative</TH>
              </TR>
            </THead>
            <TBody className="tabular text-[13px]">
              {insights.products.map((p: any) => (
                <TR key={p.productId}>
                  <TD className="font-medium">{p.productName}</TD>
                  <TD className="text-right">{p.reviews}</TD>
                  <TD className="text-right">{p.averageRating ?? '—'} ★</TD>
                  <TD className="text-right">{p.sentiment.positive}</TD>
                  <TD className="text-right">{p.sentiment.neutral}</TD>
                  <TD className={cn('text-right', p.sentiment.negative > 0 && 'font-medium text-red-600')}>{p.sentiment.negative}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
