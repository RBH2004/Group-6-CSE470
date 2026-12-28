import { useEffect, useState, type FormEvent } from 'react';
import { BadgeCheck, Building2, Clock, FileText, MailOpen, Send, XCircle } from 'lucide-react';
import { api, type Flash, type Me } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Input, Textarea } from '@/components/ui/form';
import { EmptyState, Notice, PageHeader } from '@/components/ui/misc';
import { fmtDate } from './shared';

const statusTone = { Submitted: 'warning', Approved: 'success', Rejected: 'danger' } as const;

/** Read the ?invite=… part of "#/brand-account?invite=…". */
const inviteFromHash = () => new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('invite');

/**
 * B1 for customers: apply for a verified brand account (with the trade licence),
 * see the decision, and accept an analyst invite from a Brand Admin.
 */
export function BrandAccountPage({ me, flash, onMembershipChanged }: { me: Me; flash: Flash; onMembershipChanged: () => Promise<void> }) {
  const [applications, setApplications] = useState<any[]>([]);
  const [invites, setInvites] = useState<any[]>([]);
  const [linkToken] = useState(inviteFromHash);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ brandName: '', officialDomain: '', contactEmail: '', tradeLicenceNumber: '', note: '' });
  const [licence, setLicence] = useState<File | null>(null);

  const load = async () => {
    const [a, i] = await Promise.all([api<any[]>('/api/brand-applications/mine'), api<any[]>('/api/brand-applications/invites')]);
    if (a.ok) setApplications(a.data);
    if (i.ok) setInvites(i.data);
  };
  useEffect(() => {
    load();
  }, [me.id]);

  const accept = async (token: string) => {
    setBusy(true);
    const { ok, data, error } = await api(`/api/brand-applications/invites/${token}/accept`, { method: 'POST' });
    setBusy(false);
    flash(ok ? 'success' : 'danger', ok ? data.message : error);
    if (ok) await onMembershipChanged();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const body = new FormData();
    Object.entries(form).forEach(([k, v]) => v && body.append(k, v));
    if (licence) body.append('licence', licence);
    setBusy(true);
    const { ok, data, error } = await api('/api/brand-applications', { method: 'POST', body });
    setBusy(false);
    flash(ok ? 'success' : 'danger', ok ? data.message : error);
    if (ok) {
      setForm({ brandName: '', officialDomain: '', contactEmail: '', tradeLicenceNumber: '', note: '' });
      setLicence(null);
      load();
    }
  };

  const pending = applications.find((a) => a.status === 'Submitted');
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const linkInvite = linkToken && !invites.some((i) => i.token === linkToken) ? linkToken : null;

  return (
    <div>
      <PageHeader
        title="For brands"
        description="Brands that prove they own their name get the Brand tools: official prices, competitor benchmarks, price compliance and market insights."
      />

      {(invites.length > 0 || linkInvite) && (
        <Card className="mb-6 border-zinc-900/15">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><MailOpen className="size-4" /> Team invites</CardTitle>
            <CardDescription>Accepting makes your account a Brand Analyst. Analysts can view every Brand tool but cannot change the catalog, plan or team.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {invites.map((i) => (
              <div key={i.token} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
                <div>
                  <div className="text-sm font-medium">{i.brand} invited you</div>
                  <div className="text-xs text-muted-foreground">Expires {new Date(i.expiresAt).toLocaleString('en-GB')}</div>
                </div>
                <Button size="sm" disabled={busy} onClick={() => accept(i.token)}><BadgeCheck /> Accept and join</Button>
              </div>
            ))}
            {linkInvite && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
                <div className="text-sm">You opened an invite link.</div>
                <Button size="sm" disabled={busy} onClick={() => accept(linkInvite)}><BadgeCheck /> Accept invite</Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Card>
          <CardHeader>
            <CardTitle>Apply for a verified brand account</CardTitle>
            <CardDescription>A BrandTruth admin checks the trade licence and that the contact email is on the brand's own domain.</CardDescription>
          </CardHeader>
          <CardContent>
            {pending ? (
              <Notice icon={Clock}>Your application for <b>{pending.brandName}</b> is waiting for review. You can apply again after a decision.</Notice>
            ) : (
              <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
                <Field label="Brand name">
                  <Input required value={form.brandName} onChange={set('brandName')} placeholder="Pran" />
                </Field>
                <Field label="Official web domain" hint="The domain on the brand's website.">
                  <Input required value={form.officialDomain} onChange={set('officialDomain')} placeholder="pranfoods.net" />
                </Field>
                <Field label="Work email" hint="Must end with the official domain.">
                  <Input required type="email" value={form.contactEmail} onChange={set('contactEmail')} placeholder="marketing@pranfoods.net" />
                </Field>
                <Field label="Trade licence number">
                  <Input required value={form.tradeLicenceNumber} onChange={set('tradeLicenceNumber')} placeholder="TRAD/DNCC/118204/2021" />
                </Field>
                <Field label="Trade licence file" hint="PDF, JPG, PNG or WebP, up to 5 MB." className="sm:col-span-2">
                  <Input required type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setLicence(e.target.files?.[0] ?? null)} />
                </Field>
                <Field label="Note for the reviewer (optional)" className="sm:col-span-2">
                  <Textarea rows={2} value={form.note} onChange={set('note')} />
                </Field>
                <div className="sm:col-span-2">
                  <Button type="submit" disabled={busy}><Send /> Submit application</Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Your applications</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {applications.length === 0 ? (
              <EmptyState icon={Building2} title="No applications yet" className="py-6" />
            ) : (
              applications.map((a) => (
                <div key={a.id} className="space-y-1.5 rounded-lg border border-border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{a.brandName}</span>
                    <Badge tone={statusTone[a.status as keyof typeof statusTone]}>{a.status}</Badge>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {a.officialDomain} · <FileText className="inline size-3" /> {a.tradeLicenceNumber} · sent {fmtDate(a.createdAt)}
                  </div>
                  {a.status === 'Rejected' && (
                    <Notice tone="danger" icon={XCircle}>Reason: {a.rejectionReason}</Notice>
                  )}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
