import { useState } from 'react';
import { Download, EyeOff, Lock, Trash2 } from 'lucide-react';
import { api, jsonBody, type Flash, type Me } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/form';
import { Notice, PageHeader } from '@/components/ui/misc';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { fmtDate, useApi } from '../brand/shared';

/** P7 – download your data, delete (anonymize) your account, and see how brands see you. */
export function PrivacyPage({ me, flash, onDeleted }: { me: Me; flash: Flash; onDeleted: () => void }) {
  const rules = useApi<any>('/api/privacy/rules');
  const requests = useApi<any[]>('/api/privacy/requests');
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);

  const download = async () => {
    const res = await fetch('/api/privacy/export', { credentials: 'same-origin' });
    if (!res.ok) return flash('danger', `Export failed (${res.status})`);
    const blob = await res.blob();
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `brandtruth-data-${me.id}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
    flash('success', 'Your data was downloaded as a JSON file.');
    requests.reload();
  };

  const remove = async () => {
    setBusy(true);
    const { ok, error } = await api('/api/privacy/delete', jsonBody('POST', { password, confirm }));
    setBusy(false);
    if (!ok) return flash('danger', error);
    flash('success', 'Your account was deleted. Your price reports stay, but no longer show your name.');
    setOpen(false);
    onDeleted();
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Privacy centre" description="Download everything BrandTruth holds about you, or delete your account. Brands never see who you are." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="flex flex-col">
          <CardHeader><CardTitle className="flex items-center gap-2"><Download className="size-4" /> Download your data</CardTitle><CardDescription>One JSON file with your account, price submissions, votes, trust history, alerts, reviews, concerns, baskets, notifications, moderation decisions and appeals.</CardDescription></CardHeader>
          <CardFooter className="mt-auto"><Button onClick={download}><Download /> Download JSON</Button></CardFooter>
        </Card>
        <Card className="flex flex-col">
          <CardHeader><CardTitle className="flex items-center gap-2"><Trash2 className="size-4" /> Delete your account</CardTitle><CardDescription>Your name and email are removed. Alerts, baskets and notifications are deleted. Your verified prices stay so price history does not change, but they show “Deleted user”.</CardDescription></CardHeader>
          <CardContent className="space-y-1 text-[13px]">
            {rules.data && (
              <>
                <div><span className="text-muted-foreground">Removed:</span> {rules.data.deletion.removed.join(', ')}</div>
                <div><span className="text-muted-foreground">Anonymized:</span> {rules.data.deletion.anonymized.join(', ')}</div>
                <div><span className="text-muted-foreground">Kept:</span> {rules.data.deletion.kept.join(', ')}</div>
              </>
            )}
          </CardContent>
          <CardFooter className="mt-auto">
            {me.role === 'admin' ? <span className="text-xs text-muted-foreground">Admin accounts cannot delete themselves.</span> : <Button variant="destructive" onClick={() => setOpen(true)}><Trash2 /> Delete account</Button>}
          </CardFooter>
        </Card>
      </div>

      <Notice icon={EyeOff}>
        <div className="font-medium">What brands see</div>
        Brands only see totals that cover at least {rules.data?.minAggregateCustomers ?? 5} different customers; smaller groups show as “suppressed”. Concern and review text is shown without your name, and {rules.data?.piiStripping ?? 'emails and phone numbers are removed.'}
      </Notice>

      <Card className="overflow-hidden">
        <CardHeader><CardTitle className="flex items-center gap-2"><Lock className="size-4" /> Your requests</CardTitle></CardHeader>
        {requests.data?.length ? (
          <Table>
            <THead><TR className="hover:bg-transparent"><TH>Date</TH><TH>Request</TH><TH>Status</TH><TH>Details</TH></TR></THead>
            <TBody className="text-[13px]">
              {requests.data.map((r) => (
                <TR key={r.id}>
                  <TD>{fmtDate(r.createdAt)}</TD>
                  <TD className="capitalize">{r.type}</TD>
                  <TD><Badge tone="success">{r.status}</Badge></TD>
                  <TD className="text-xs text-muted-foreground">{r.details ? Object.entries(r.details).filter(([, v]) => typeof v === 'number').map(([k, v]) => `${k}: ${v}`).join(', ') : '—'}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        ) : (
          <CardContent><p className="text-sm text-muted-foreground">No requests yet.</p></CardContent>
        )}
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete your account?</DialogTitle>
            <DialogDescription>This cannot be undone. You will be signed out.</DialogDescription>
          </DialogHeader>
          <Field label="Password"><Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></Field>
          <Field label='Type "DELETE" to confirm'><Input value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="destructive" disabled={busy || !password || confirm !== 'DELETE'} onClick={remove}>Delete my account</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
