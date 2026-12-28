import { useEffect, useState } from 'react';
import { Clock, Gavel, History, Scale, ShieldCheck, Users } from 'lucide-react';
import { api, jsonBody, taka, type Flash, type Me } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { EmptyState, Notice, PageHeader } from '@/components/ui/misc';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { Stars } from '@/components/ui/misc';
import { EvidenceLinks } from './SubmitPricePage';

const KINDS: Array<{ value: string; label: string }> = [
  { value: '', label: 'All kinds' },
  { value: 'price_outlier', label: 'Price far from median' },
  { value: 'anomaly', label: 'Statistical outlier' },
  { value: 'dispute', label: 'Disputed price' },
  { value: 'burst', label: 'Submission burst' },
  { value: 'collusion', label: 'Mutual confirmations' },
  { value: 'match', label: 'Unclear product match' },
  { value: 'review_report', label: 'Reported review' },
  { value: 'concern', label: 'Escalated concern' },
];

export const SEVERITY: Record<number, { label: string; tone: 'danger' | 'warning' | 'info' | 'outline' }> = {
  4: { label: 'Critical', tone: 'danger' },
  3: { label: 'High', tone: 'danger' },
  2: { label: 'Medium', tone: 'warning' },
  1: { label: 'Low', tone: 'outline' },
};

const age = (hours: number) => (hours < 1 ? 'just now' : hours < 48 ? `${hours} h old` : `${Math.round(hours / 24)} days old`);
const when = (d: string) => new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const MIN_REASON = 5;

/**
 * P6 – one console for every case: flagged prices, disputes, suspicious accounts (P3),
 * unclear product matches (P1), reported reviews and escalated concerns.
 * Sorted by severity, then age. Every decision needs a reason and can be appealed;
 * an appeal is decided by a different moderator.
 */
export function ModerationPage({ me, flash, onChanged, onOpenConcerns }: { me: Me; flash: Flash; onChanged: () => void; onOpenConcerns: () => void }) {
  const [kind, setKind] = useState('');
  const [cases, setCases] = useState<any[] | null>(null);
  const [appeals, setAppeals] = useState<any[]>([]);
  const [actions, setActions] = useState<any[]>([]);
  const [deciding, setDeciding] = useState<{ item: any; decision: any } | null>(null);
  const [reason, setReason] = useState('');
  const [variantId, setVariantId] = useState('');
  const [appealDecision, setAppealDecision] = useState<{ appeal: any; outcome: 'uphold' | 'overturn' } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const [c, a, l] = await Promise.all([
      api<any[]>(`/api/moderation/cases${kind ? `?kind=${kind}` : ''}`),
      api<any[]>('/api/moderation/appeals'),
      api<any[]>('/api/moderation/actions'),
    ]);
    if (c.ok) setCases(c.data);
    if (a.ok) setAppeals(a.data);
    if (l.ok) setActions(l.data);
    onChanged();
  };

  useEffect(() => {
    load();
  }, [kind]);

  const openDecision = (item: any, decision: any) => {
    setDeciding({ item, decision });
    setReason('');
    setVariantId(item.match?.suggested?.variantId ? String(item.match.suggested.variantId) : '');
  };

  const decide = async () => {
    if (!deciding) return;
    setBusy(true);
    const body: Record<string, unknown> = { decision: deciding.decision.value, reason };
    if (deciding.item.kind === 'match' && deciding.decision.value === 'link' && variantId) body.variantId = Number(variantId);
    const { ok, data, error } = await api(`/api/moderation/cases/${deciding.item.kind}/${deciding.item.caseId}/decide`, jsonBody('POST', body));
    setBusy(false);
    flash(ok ? 'success' : 'danger', ok ? data.message ?? 'Decision saved.' : error);
    if (ok) {
      setDeciding(null);
      load();
    }
  };

  const decideAppeal = async () => {
    if (!appealDecision) return;
    setBusy(true);
    const { ok, data, error } = await api(`/api/moderation/appeals/${appealDecision.appeal.id}/decide`, jsonBody('POST', { outcome: appealDecision.outcome, reason }));
    setBusy(false);
    flash(ok ? 'success' : 'danger', ok ? data.message : error);
    if (ok) {
      setAppealDecision(null);
      load();
    }
  };

  const decidableAppeals = appeals.filter((a) => a.canDecide).length;

  return (
    <div>
      <PageHeader
        title="Moderation console"
        description="Every case that needs a person: flagged prices, disputes, suspicious accounts, unclear product matches, reported reviews and escalated concerns. Highest severity first, then oldest."
        actions={
          <Button variant="outline" size="sm" onClick={onOpenConcerns}>
            Concern threads
          </Button>
        }
      />

      <Tabs defaultValue="queue">
        <TabsList>
          <TabsTrigger value="queue">Queue <CountPill n={cases?.length ?? 0} /></TabsTrigger>
          <TabsTrigger value="appeals">Appeals <CountPill n={appeals.length} /></TabsTrigger>
          <TabsTrigger value="log">Action log</TabsTrigger>
        </TabsList>

        <TabsContent value="queue">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Select className="w-56" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Filter by kind">
              {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
            </Select>
            <span className="text-xs text-muted-foreground">Every decision needs a written reason and is saved to the audit trail.</span>
          </div>
          {cases && cases.length === 0 ? (
            <Card>
              <EmptyState icon={ShieldCheck} title="The queue is empty" description="Nothing needs a moderator decision right now." />
            </Card>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {(cases ?? []).map((item) => (
                <CaseCard key={item.key} item={item} onDecide={(d) => openDecision(item, d)} />
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="appeals">
          {appeals.length === 0 ? (
            <Card><EmptyState icon={Scale} title="No open appeals" description="Users can appeal a decision about their own content within 14 days." /></Card>
          ) : (
            <div className="space-y-3">
              {decidableAppeals < appeals.length && (
                <Notice icon={Users}>An appeal must be decided by a different moderator from the one who made the decision. Appeals of your own decisions are shown but locked.</Notice>
              )}
              {appeals.map((a) => (
                <Card key={a.id}>
                  <CardContent className="space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-[13px] font-semibold">{a.appellant.name} appeals: {a.action.kindLabel}</div>
                        <div className="text-xs text-muted-foreground">{a.action.target} · {when(a.at)}</div>
                      </div>
                      <Badge tone="warning">Open</Badge>
                    </div>
                    <div className="grid gap-3 md:grid-cols-2">
                      <div className="rounded-lg bg-muted/60 px-3 py-2 text-[13px]">
                        <div className="text-xs text-muted-foreground">Original decision by {a.action.moderator} ({when(a.action.at)})</div>
                        <div className="mt-0.5"><span className="font-medium capitalize">{a.action.decision.replace('_', ' ')}</span>: {a.action.reason}</div>
                        {a.action.trustDelta ? <div className="tabular mt-0.5 text-xs text-muted-foreground">Trust change {a.action.trustDelta}</div> : null}
                      </div>
                      <div className="rounded-lg border border-border px-3 py-2 text-[13px]">
                        <div className="text-xs text-muted-foreground">Appeal</div>
                        <div className="mt-0.5">{a.reason}</div>
                      </div>
                    </div>
                  </CardContent>
                  <CardFooter>
                    {a.canDecide ? (
                      <>
                        <Button size="sm" variant="outline" onClick={() => { setAppealDecision({ appeal: a, outcome: 'uphold' }); setReason(''); }}>Uphold decision</Button>
                        <Button size="sm" onClick={() => { setAppealDecision({ appeal: a, outcome: 'overturn' }); setReason(''); }}>Overturn</Button>
                      </>
                    ) : (
                      <span className="text-xs text-muted-foreground">You made the original decision, so another moderator must decide this appeal.</span>
                    )}
                  </CardFooter>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="log">
          <Card className="overflow-hidden">
            {actions.length === 0 ? (
              <EmptyState icon={History} title="No decisions yet" />
            ) : (
              <Table wrapperClassName="max-h-[560px]">
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>When</TH>
                    <TH>Moderator</TH>
                    <TH>Case</TH>
                    <TH>Decision</TH>
                    <TH>Reason</TH>
                    <TH className="text-right">Trust</TH>
                  </TR>
                </THead>
                <TBody className="text-[13px]">
                  {actions.map((a) => (
                    <TR key={a.id}>
                      <TD className="whitespace-nowrap text-muted-foreground">{when(a.at)}</TD>
                      <TD>{a.moderator}</TD>
                      <TD><div>{a.kindLabel}</div><div className="text-xs text-muted-foreground">{a.target}</div></TD>
                      <TD className="capitalize">{String(a.decision).replace('_', ' ')}</TD>
                      <TD className="max-w-xs">{a.reason}</TD>
                      <TD className="tabular text-right">{a.trustDelta ? (a.trustDelta > 0 ? `+${a.trustDelta}` : a.trustDelta) : '—'}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={!!deciding} onOpenChange={(o) => !o && setDeciding(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{deciding?.decision.label}</DialogTitle>
            <DialogDescription>{deciding?.item.title}. The reason is shown to the person affected and saved to the audit trail.</DialogDescription>
          </DialogHeader>
          {deciding?.item.kind === 'match' && deciding.decision.value === 'link' && (
            <Field label="Variant to link to" hint={`Suggested: ${deciding.item.match?.suggested?.title ?? 'none'} (variant #${deciding.item.match?.suggested?.variantId ?? '—'})`}>
              <Input type="number" value={variantId} onChange={(e) => setVariantId(e.target.value)} />
            </Field>
          )}
          <Field label="Reason" hint={`At least ${MIN_REASON} characters.`}>
            <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="What you checked and why you decided this." />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeciding(null)}>Cancel</Button>
            <Button variant={deciding?.decision.tone === 'destructive' ? 'destructive' : 'default'} disabled={busy || reason.trim().length < MIN_REASON} onClick={decide}>
              <Gavel /> Save decision
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!appealDecision} onOpenChange={(o) => !o && setAppealDecision(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{appealDecision?.outcome === 'overturn' ? 'Overturn the decision' : 'Uphold the decision'}</DialogTitle>
            <DialogDescription>
              {appealDecision?.outcome === 'overturn'
                ? 'The record is restored (a rejected price becomes verified, a removed review comes back) and the trust penalty is returned.'
                : 'The original decision stays. The user sees your reason.'}
            </DialogDescription>
          </DialogHeader>
          <Field label="Reason" hint={`At least ${MIN_REASON} characters. ${me.name} will be recorded as the deciding moderator.`}>
            <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAppealDecision(null)}>Cancel</Button>
            <Button disabled={busy || reason.trim().length < MIN_REASON} onClick={decideAppeal}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CaseCard({ item, onDecide }: { item: any; onDecide: (decision: any) => void }) {
  const sev = SEVERITY[item.severity] ?? SEVERITY[1];
  return (
    <Card className="flex flex-col">
      <CardContent className="flex-1 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={sev.tone}>{sev.label}</Badge>
              <Badge tone="outline">{item.kindLabel}</Badge>
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Clock className="size-3" />{age(item.ageHours)}</span>
            </div>
            <h3 className="mt-1.5 truncate font-semibold tracking-tight">{item.title}</h3>
          </div>
        </div>
        <p className="text-[13px] text-zinc-700">{item.reason}</p>

        {item.subject && (
          <div className="text-xs text-muted-foreground">
            Account: <span className="font-medium text-zinc-700">{item.subject.name}</span>
            {item.subject.level && <> · {item.subject.level} (trust {Number(item.subject.trustScore).toFixed(2)})</>}
            {item.related && <> and <span className="font-medium text-zinc-700">{item.related.name}</span> · {item.related.level}</>}
          </div>
        )}

        {item.submission && (
          <div className="rounded-lg bg-muted/60 px-3 py-2 text-[13px]">
            <div className="flex flex-wrap justify-between gap-2">
              <span>{item.submission.store} · {item.submission.region}</span>
              <span className="tabular font-semibold">{taka(item.submission.price)}</span>
            </div>
            <div className="tabular text-xs text-muted-foreground">
              Median {taka(item.submission.referenceMedian)}{item.submission.deviationPercent !== null && <> · {item.submission.deviationPercent}% away</>}
              {item.details?.z !== undefined && item.details?.z !== null && <> · z-score {item.details.z}</>}
              {' '}· {item.submission.disputeCount} dispute(s)
            </div>
            <div className="mt-2"><EvidenceLinks evidence={item.submission.evidence} compact /></div>
          </div>
        )}

        {item.match && (
          <div className="rounded-lg bg-muted/60 px-3 py-2 text-[13px]">
            <div>Listing <span className="font-medium">“{item.match.title}”</span> at {item.match.store ?? '—'} {item.match.price ? `(${taka(item.match.price)})` : ''}</div>
            <div className="text-xs text-muted-foreground">Best catalog match: {item.match.suggested?.title ?? '—'}</div>
            {item.match.breakdown && (
              <div className="tabular mt-1 text-xs text-muted-foreground">
                Similarity {item.match.score} = title {item.match.breakdown.title} · brand {item.match.breakdown.brand} · specs {item.match.breakdown.specs}
                {item.match.breakdown.modelConflict ? ' · model codes differ' : ''}
              </div>
            )}
          </div>
        )}

        {item.recentSubmissions?.length > 0 && (
          <div className="rounded-lg border border-border">
            <div className="border-b border-border px-3 py-1.5 text-xs font-medium">Latest submissions</div>
            <ul className="max-h-40 divide-y divide-border overflow-y-auto text-xs">
              {item.recentSubmissions.map((s: any) => (
                <li key={s.id} className="flex justify-between gap-2 px-3 py-1.5">
                  <span className="truncate">{s.product} · {s.store}</span>
                  <span className="tabular shrink-0 text-muted-foreground">{taka(s.price)} · {when(s.createdAt)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {item.review && (
          <div className="rounded-lg bg-muted/60 px-3 py-2 text-[13px]">
            <Stars value={item.review.rating} />
            <p className="mt-1">{item.review.comment}</p>
            <p className="mt-1 text-xs text-muted-foreground">Reported by {item.review.reportedBy}</p>
          </div>
        )}

        {item.concern && (
          <div className="rounded-lg bg-muted/60 px-3 py-2 text-[13px]">
            <div className="text-xs text-muted-foreground">To {item.concern.brand}</div>
            <p className="mt-0.5">{item.concern.message}</p>
          </div>
        )}
      </CardContent>
      <CardFooter className="flex-wrap">
        {item.decisions.map((d: any) => (
          <Button key={d.value} size="sm" variant={d.tone === 'destructive' ? 'destructive' : d.tone === 'outline' ? 'outline' : 'default'} className="flex-1" onClick={() => onDecide(d)}>
            {d.label}
          </Button>
        ))}
      </CardFooter>
    </Card>
  );
}

function CountPill({ n }: { n: number }) {
  return <span className="tabular ml-1 rounded-full bg-zinc-200/70 px-1.5 text-[10.5px] font-semibold text-zinc-700">{n}</span>;
}
