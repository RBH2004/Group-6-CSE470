import { useEffect, useState } from 'react';
import { Check, ExternalLink, Inbox, X } from 'lucide-react';
import { api, jsonBody, type Flash } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, Textarea } from '@/components/ui/form';
import { EmptyState, Notice, PageHeader } from '@/components/ui/misc';
import { Segmented } from '@/components/ui/tabs';
import { fmtDate } from './shared';

type Filter = 'Submitted' | 'Approved' | 'Rejected' | 'all';
const statusTone = { Submitted: 'warning', Approved: 'success', Rejected: 'danger' } as const;

/** B1 for platform admins: approve or reject brand applications (a reason is required to reject). */
export function BrandApprovalsPage({ flash }: { flash: Flash }) {
  const [filter, setFilter] = useState<Filter>('Submitted');
  const [rows, setRows] = useState<any[]>([]);
  const [rejecting, setRejecting] = useState<any | null>(null);
  const [reason, setReason] = useState('');

  const load = async () => {
    const { ok, data } = await api<any[]>(`/api/admin/brand-applications${filter === 'all' ? '' : `?status=${filter}`}`);
    if (ok) setRows(data);
  };
  useEffect(() => {
    load();
  }, [filter]);

  const decide = async (id: number, decision: 'approve' | 'reject', why?: string) => {
    const { ok, error } = await api(`/api/admin/brand-applications/${id}/decide`, jsonBody('POST', { decision, reason: why }));
    flash(ok ? 'success' : 'danger', ok ? (decision === 'approve' ? 'Brand approved. The applicant is now its Brand Admin.' : 'Application rejected. The applicant sees your reason.') : error);
    if (ok) {
      setRejecting(null);
      setReason('');
      load();
    }
  };

  return (
    <div>
      <PageHeader
        title="Brand approvals"
        description="Check the trade licence and that the work email is on the brand's official domain. Only approved brands can use the Brand tools."
        actions={
          <Segmented<Filter>
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'Submitted', label: 'Waiting' },
              { value: 'Approved', label: 'Approved' },
              { value: 'Rejected', label: 'Rejected' },
              { value: 'all', label: 'All' },
            ]}
          />
        }
      />

      {rows.length === 0 ? (
        <Card>
          <EmptyState icon={Inbox} title="Nothing here" description={filter === 'Submitted' ? 'No brand applications are waiting for review.' : undefined} />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {rows.map((a) => (
            <Card key={a.id} className="flex flex-col">
              <CardContent className="flex-1 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold tracking-tight">{a.brandName}</h3>
                    <p className="text-xs text-muted-foreground">by {a.applicant.name} ({a.applicant.email}) · {fmtDate(a.createdAt)}</p>
                  </div>
                  <Badge tone={statusTone[a.status as keyof typeof statusTone]}>{a.status}</Badge>
                </div>
                <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1 text-[13px]">
                  <dt className="text-muted-foreground">Domain</dt>
                  <dd>{a.officialDomain}</dd>
                  <dt className="text-muted-foreground">Work email</dt>
                  <dd className="truncate">{a.contactEmail}</dd>
                  <dt className="text-muted-foreground">Licence no.</dt>
                  <dd className="font-mono text-xs leading-5">{a.tradeLicenceNumber}</dd>
                </dl>
                {a.note && <p className="rounded-lg bg-muted/60 px-3 py-2 text-[13px] text-zinc-700">{a.note}</p>}
                {a.status === 'Rejected' && <Notice tone="danger">Reason: {a.rejectionReason}</Notice>}
                {a.hasLicence && (
                  <Button variant="outline" size="xs" asChild>
                    <a href={`/api/admin/brand-applications/${a.id}/licence`} target="_blank" rel="noreferrer"><ExternalLink /> View trade licence</a>
                  </Button>
                )}
              </CardContent>
              {a.status === 'Submitted' && (
                <CardFooter>
                  <Button size="sm" className="flex-1" onClick={() => decide(a.id, 'approve')}><Check /> Approve</Button>
                  <Button size="sm" variant="destructive" className="flex-1" onClick={() => setRejecting(a)}><X /> Reject</Button>
                </CardFooter>
              )}
            </Card>
          ))}
        </div>
      )}

      <Dialog open={!!rejecting} onOpenChange={(open) => !open && setRejecting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject {rejecting?.brandName}?</DialogTitle>
            <DialogDescription>The applicant sees this reason and can apply again.</DialogDescription>
          </DialogHeader>
          <Field label="Reason">
            <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="The trade licence is for a different company." />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejecting(null)}>Cancel</Button>
            <Button variant="destructive" disabled={reason.trim().length < 5} onClick={() => decide(rejecting.id, 'reject', reason)}>Reject application</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
