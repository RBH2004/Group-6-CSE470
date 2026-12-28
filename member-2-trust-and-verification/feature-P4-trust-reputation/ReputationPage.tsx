import { Award, Medal, Store, TrendingDown, TrendingUp } from 'lucide-react';
import { type Me } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState, Notice, PageHeader, Progress } from '@/components/ui/misc';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { KpiCard, fmtDate, useApi } from '../brand/shared';

const levelTone = (level: string) => (level === 'Guardian' || level === 'Trusted' ? 'success' : level === 'Contributor' ? 'info' : level === 'Restricted' ? 'danger' : 'neutral') as 'success' | 'info' | 'danger' | 'neutral';

/** P4 – your reputation level, badges and trust history; public leaderboard and store reliability. */
export function ReputationPage({ me, onSignIn }: { me: Me | null; onSignIn: () => void }) {
  const profile = useApi<any>(me ? '/api/reputation/me' : null);
  const board = useApi<any[]>('/api/reputation/leaderboard');
  const sources = useApi<any[]>('/api/reputation/sources');
  const rules = useApi<any>('/api/reputation/rules');
  const p = profile.data;

  return (
    <div className="space-y-6">
      <PageHeader title="Reputation" description="Your trust score is the weight of your votes. It rises when your prices are verified and falls when they are rejected. Stores earn a reliability score the same way." />

      {!me ? (
        <Card>
          <EmptyState icon={Award} title="Sign in to see your level and badges" description="The leaderboard and store reliability below are public." action={<Button onClick={onSignIn}>Sign in</Button>} />
        </Card>
      ) : p ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard label="Level" value={<Badge tone={levelTone(p.level)} className="text-sm">{p.level}</Badge>} hint={p.nextLevel ? `${p.nextLevel} at ${p.nextAt}` : 'Highest level'} />
            <KpiCard label="Trust score (vote weight)" value={Number(p.trustScore).toFixed(2)} hint={`Range ${p.rules.min}–${p.rules.max}, new accounts ${p.rules.baseline}`} />
            <KpiCard label="Verified prices" value={p.stats.verified} hint={`${p.stats.rejected} rejected · ${p.stats.pending} pending`} />
            <KpiCard label="Votes cast" value={p.stats.votes} hint={`${p.stats.correctVotes} matched the final outcome`} />
          </div>
          {p.nextLevel && (
            <Card>
              <CardContent className="space-y-2">
                <div className="flex justify-between text-[13px]"><span>Progress to {p.nextLevel}</span><span className="tabular text-muted-foreground">{p.progressToNext}%</span></div>
                <Progress value={p.progressToNext} />
              </CardContent>
            </Card>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader><CardTitle>Badges</CardTitle><CardDescription>Earned automatically from your verified prices and votes.</CardDescription></CardHeader>
              <CardContent>
                {p.badges.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No badges yet. Your first verified price earns one.</p>
                ) : (
                  <ul className="space-y-2">
                    {p.badges.map((b: any) => (
                      <li key={b.code} className="flex items-start gap-2.5"><Medal className="mt-0.5 size-4 text-amber-600" /><div><div className="text-[13px] font-medium">{b.label}</div><div className="text-xs text-muted-foreground">{b.description}</div></div></li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
            <Card className="overflow-hidden">
              <CardHeader><CardTitle>Trust history</CardTitle><CardDescription>Every change, with the reason.</CardDescription></CardHeader>
              {p.history.length === 0 ? (
                <CardContent><p className="text-sm text-muted-foreground">No changes yet.</p></CardContent>
              ) : (
                <Table wrapperClassName="max-h-72">
                  <TBody className="text-[13px]">
                    {p.history.map((h: any) => (
                      <TR key={h.id}>
                        <TD className="whitespace-nowrap text-muted-foreground">{fmtDate(h.at)}</TD>
                        <TD>{h.reason}</TD>
                        <TD className={`tabular whitespace-nowrap text-right font-medium ${h.delta >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                          {h.delta >= 0 ? <TrendingUp className="mr-1 inline size-3.5" /> : <TrendingDown className="mr-1 inline size-3.5" />}
                          {h.delta > 0 ? '+' : ''}{h.delta}
                        </TD>
                        <TD className="tabular text-right text-muted-foreground">{Number(h.scoreAfter).toFixed(2)}</TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              )}
            </Card>
          </div>
        </>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="overflow-hidden">
          <CardHeader><CardTitle>Top contributors</CardTitle><CardDescription>Customers by trust score. Names are shortened.</CardDescription></CardHeader>
          <Table>
            <THead><TR className="hover:bg-transparent"><TH>#</TH><TH>Name</TH><TH>Level</TH><TH className="text-right">Score</TH><TH className="text-right">Verified</TH></TR></THead>
            <TBody className="text-[13px]">
              {(board.data ?? []).map((r, i) => (
                <TR key={r.userId}>
                  <TD className="tabular text-muted-foreground">{i + 1}</TD>
                  <TD className="font-medium">{r.name}</TD>
                  <TD><Badge tone={levelTone(r.level)}>{r.level}</Badge></TD>
                  <TD className="tabular text-right">{Number(r.trustScore).toFixed(2)}</TD>
                  <TD className="tabular text-right">{r.verified}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
        <Card className="overflow-hidden">
          <CardHeader><CardTitle className="flex items-center gap-2"><Store className="size-4" /> Store reliability</CardTitle><CardDescription>{rules.data?.sourceFormula}</CardDescription></CardHeader>
          <Table wrapperClassName="max-h-96">
            <THead><TR className="hover:bg-transparent"><TH>Store</TH><TH className="text-right">Confirmed</TH><TH className="text-right">Unconfirmed</TH><TH>Reliability</TH></TR></THead>
            <TBody className="text-[13px]">
              {(sources.data ?? []).map((s) => (
                <TR key={s.storeId}>
                  <TD><div className="font-medium">{s.store}</div><div className="text-xs capitalize text-muted-foreground">{s.channel}{!s.active && ' · deactivated'}</div></TD>
                  <TD className="tabular text-right">{s.confirmed}</TD>
                  <TD className="tabular text-right">{s.unconfirmed}</TD>
                  <TD><Badge tone={s.level === 'High' ? 'success' : s.level === 'Medium' ? 'warning' : 'danger'}>{s.level} · {s.score}</Badge></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      </div>

      {rules.data && (
        <Notice icon={Award}>
          <div className="font-medium">How the score works</div>
          <div>{rules.data.formula}</div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {rules.data.levels.map((l: any) => <Badge key={l.level} tone={levelTone(l.level)}>{l.level} ≥ {l.min}</Badge>)}
          </div>
        </Notice>
      )}
    </div>
  );
}
