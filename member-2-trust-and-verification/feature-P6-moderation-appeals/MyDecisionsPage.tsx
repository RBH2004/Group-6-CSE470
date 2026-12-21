import { useState } from 'react';
import { Gavel, Scale } from 'lucide-react';
import { api, jsonBody, type Flash } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, Textarea } from '@/components/ui/form';
import { EmptyState, Notice, PageHeader } from '@/components/ui/misc';
import { LoadError, fmtDate, useApi } from '../brand/shared';

const appealTone = { Open: 'warning', Upheld: 'neutral', Overturned: 'success' } as const;

/** P6 – moderator decisions about your content, with a 14-day appeal (decided by a different moderator). */
export function MyDecisionsPage({ flash }: { flash: Flash }) {
  const { data, error, reload } = useApi<any[]>('/api/my-decisions');
  const [appealing, setAppealing] = useState<any | null>(null);
  const [reason, setReason] = useState('');

  const submit = async () => {
    const { ok, error } = await api(`/api/my-decisions/${appealing.id}/appeal`, jsonBody('POST', { reason }));
    flash(ok ? 'success' : 'danger', ok ? 'Appeal sent. A different moderator will review it.' : error);
    if (ok) {
      setAppealing(null);
      setReason('');
      reload();
    }
  };

  return (
    <div>
      <PageHeader title="Decisions & appeals" description="Moderator decisions about your prices, reviews and account. You can appeal each one once, within 14 days. A different moderator decides the appeal." />
      <LoadError error={error} />
      {data && data.length === 0 ? (
        <Card><EmptyState icon={Scale} title="No decisions about your content" description="When a moderator decides a case about your price, review or account, it shows here." /></Card>
      ) : (
        <div className="space-y-3">
          {(data ?? []).map((d) => (
            <Card key={d.id}>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-[13px] font-semibold">{d.kindLabel}: <span className="capitalize">{String(d.decision).replace('_', ' ')}</span></div>
                    <div className="text-xs text-muted-foreground">{d.target} · {fmtDate(d.at)}</div>
                  </div>
                  <div className="flex gap-1.5">
                    {d.trustDelta ? <Badge tone={d.trustDelta < 0 ? 'danger' : 'success'}>Trust {d.trustDelta > 0 ? '+' : ''}{d.trustDelta}</Badge> : null}
                    {d.appeal && <Badge tone={appealTone[d.appeal.status as keyof typeof appealTone]}>Appeal {d.appeal.status.toLowerCase()}</Badge>}
                  </div>
                </div>
                <p className="rounded-lg bg-muted/60 px-3 py-2 text-[13px]">Moderator's reason: {d.reason}</p>
                {d.appeal?.decisionReason && <Notice tone={d.appeal.status === 'Overturned' ? 'success' : 'neutral'}>Appeal decision: {d.appeal.decisionReason}</Notice>}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">
                    {d.canAppeal ? `You can appeal until ${fmtDate(d.appealDeadline)}.` : d.appeal ? `You appealed: “${d.appeal.reason}”` : d.appealable ? 'The appeal window has closed.' : 'This decision cannot be appealed.'}
                  </span>
                  {d.canAppeal && <Button size="sm" variant="outline" onClick={() => setAppealing(d)}><Gavel /> Appeal</Button>}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={!!appealing} onOpenChange={(o) => !o && setAppealing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Appeal this decision</DialogTitle>
            <DialogDescription>Explain what the moderator missed. A different moderator will decide.</DialogDescription>
          </DialogHeader>
          <Field label="Why the decision is wrong" hint="At least 10 characters.">
            <Textarea rows={4} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAppealing(null)}>Cancel</Button>
            <Button disabled={reason.trim().length < 10} onClick={submit}>Send appeal</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
