import { useEffect, useState } from 'react';
import { BadgeCheck, Check, MapPin, X } from 'lucide-react';
import { api, type Flash, type Me } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter } from '@/components/ui/card';
import { EmptyState, PageHeader, Progress } from '@/components/ui/misc';
import { EvidenceLinks } from './SubmitPricePage';

/** Community verification feed: one trust-weighted vote per user. */
export function VerifyPage({ me, flash, onVoted, onSignIn }: { me: Me | null; flash: Flash; onVoted: () => void; onSignIn: () => void }) {
  const [items, setItems] = useState<any[]>([]);
  const [loaded, setLoaded] = useState(false);

  const load = async () => {
    try {
      const res = await fetch('/api/verification');
      if (res.ok) setItems(await res.json());
    } catch (err) {
      console.error(err);
    }
    setLoaded(true);
  };

  useEffect(() => {
    load();
  }, [me?.id]);

  const vote = async (id: number, decision: 'confirm' | 'dispute') => {
    const { ok, data, error } = await api(`/api/verification/${id}/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision }),
    });
    flash(ok ? (data.status === 'Verified' ? 'success' : 'info') : 'danger', ok ? data.message : error);
    load();
    onVoted(); // trust may have changed
  };

  return (
    <div>
      <PageHeader
        title="Verify prices"
        description="Each vote is weighted by the voter's trust score. A confirm score of 3.0 verifies a price; two disputes send it to moderators."
        actions={
          me ? (
            <div className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs">
              Your vote weight <span className="tabular ml-1 font-semibold">{Number(me.trustScore).toFixed(2)}</span>
            </div>
          ) : (
            <Button size="sm" variant="outline" onClick={onSignIn}>Sign in to vote</Button>
          )
        }
      />

      {loaded && items.length === 0 ? (
        <Card>
          <EmptyState icon={BadgeCheck} title="All caught up" description="Nothing is waiting for verification right now." />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {items.map((item) => {
            const score = Number(item.summary?.confirmScore ?? 0);
            const threshold = Number(item.summary?.threshold ?? 3);
            const disputes = item.summary?.disputeCount ?? 0;
            const blockedReason = !me ? 'Sign in to vote' : item.isOwn ? 'This is your submission' : item.myVote ? `You voted ${item.myVote}` : '';
            return (
              <Card key={item.id} className="flex flex-col">
                <CardContent className="flex-1 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate font-semibold tracking-tight">{item.productName}</h3>
                      <p className="mt-0.5 text-xs text-muted-foreground">{item.variantLabel}</p>
                    </div>
                    <Badge tone="warning">{item.status}</Badge>
                  </div>

                  <div className="flex items-end justify-between gap-3">
                    <div>
                      <div className="tabular text-2xl font-semibold tracking-tight">৳{item.price?.toLocaleString()}</div>
                      {item.referenceMedian && (
                        <div className="tabular mt-0.5 text-xs text-muted-foreground">
                          Median ৳{Number(item.referenceMedian).toLocaleString()} · {item.deviationPercent}% away
                        </div>
                      )}
                    </div>
                    <div className="text-right text-xs text-muted-foreground">
                      <div className="inline-flex items-center gap-1"><MapPin className="size-3" />{item.store}</div>
                      <div>{item.region} · {item.date}</div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">{disputes} dispute{disputes === 1 ? '' : 's'}</span>
                      <span className="tabular font-medium">{score.toFixed(1)} / {threshold.toFixed(1)}</span>
                    </div>
                    <Progress value={(score / threshold) * 100} />
                  </div>

                  <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>
                      by {item.submittedBy?.name} <span className="tabular">(trust {Number(item.submittedBy?.trustScore ?? 0).toFixed(2)})</span>
                    </span>
                    {item.submitterLevel && <Badge tone="outline" title="Contributor level from the trust score (P4)">{item.submitterLevel}</Badge>}
                  </div>
                  <EvidenceLinks evidence={item.evidence} />
                </CardContent>
                <CardFooter className="flex-col items-stretch">
                  <div className="flex gap-2">
                    <Button size="sm" className="flex-1" disabled={!item.canVote} onClick={() => vote(item.id, 'confirm')}>
                      <Check /> Confirm{me ? <span className="tabular opacity-60">+{Number(me.trustScore).toFixed(1)}</span> : null}
                    </Button>
                    <Button size="sm" variant="outline" className="flex-1" disabled={!item.canVote} onClick={() => vote(item.id, 'dispute')}>
                      <X /> Dispute
                    </Button>
                  </div>
                  {blockedReason && <p className="text-center text-[11px] text-muted-foreground">{blockedReason}</p>}
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
