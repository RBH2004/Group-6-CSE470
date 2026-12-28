import { useState, type FormEvent } from 'react';
import { BadgeCheck, Copy, UserMinus, UserPlus, X } from 'lucide-react';
import { api, initials, jsonBody, roleLabel } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/form';
import { EmptyState, PageHeader } from '@/components/ui/misc';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { fmtDate, isBrandAdmin, KpiCard, LoadError, useApi, type BrandPageProps } from './shared';

const inviteTone = { Pending: 'warning', Accepted: 'success', Expired: 'outline', Revoked: 'outline' } as const;

/** B1: the verified brand's workspace – verification status, plan, team members and analyst invites. */
export function WorkspacePage({ me, flash }: BrandPageProps) {
  const { data, error, reload } = useApi<any>('/api/brand/workspace');
  const [email, setEmail] = useState('');
  const admin = isBrandAdmin(me);

  const invite = async (e: FormEvent) => {
    e.preventDefault();
    const { ok, data: res, error: err } = await api('/api/brand/workspace/invites', jsonBody('POST', { email }));
    flash(ok ? 'success' : 'danger', ok ? res.message : err);
    if (ok) {
      setEmail('');
      reload();
    }
  };
  const act = async (url: string, done: string) => {
    const { ok, error: err } = await api(url, { method: 'DELETE' });
    flash(ok ? 'success' : 'danger', ok ? done : err);
    if (ok) reload();
  };
  const copy = async (link: string) => {
    const base = `${window.location.origin}${window.location.pathname}`;
    await navigator.clipboard?.writeText(`${base}#/brand-account?${link.split('?')[1]}`);
    flash('success', 'Invite link copied.');
  };

  if (!data) return <LoadError error={error} />;

  return (
    <div>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            {data.brand.name} <BadgeCheck className="size-5 text-emerald-600" aria-label="Verified brand" />
          </span>
        }
        description={`Verified brand account for ${data.brand.officialDomain}. Your role: ${roleLabel[me.role]}.`}
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Verification" value={<span className="text-emerald-700">Approved</span>} hint={`since ${fmtDate(data.brand.verifiedAt)}`} />
        <KpiCard label="Trade licence" value={<span className="font-mono text-sm">{data.application?.tradeLicenceNumber ?? '—'}</span>} />
        <KpiCard label="Plan" value={data.plan.name} hint="Change it in Plan & billing" />
        <KpiCard label="Team" value={data.members.length} hint={`${data.invites.filter((i: any) => i.state === 'Pending').length} pending invite(s)`} />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Team members</CardTitle>
            <CardDescription>The Brand Admin can change the catalog, plan and team. Analysts can only view.</CardDescription>
          </CardHeader>
          <CardContent className="px-2 pb-2">
            <Table>
              <THead>
                <TR>
                  <TH>Name</TH>
                  <TH>Role</TH>
                  <TH>Joined</TH>
                  {admin && <TH />}
                </TR>
              </THead>
              <TBody>
                {data.members.map((m: any) => (
                  <TR key={m.id}>
                    <TD>
                      <div className="flex items-center gap-2">
                        <span className="flex size-7 items-center justify-center rounded-full bg-zinc-900 text-[11px] font-semibold text-white">{initials(m.name)}</span>
                        <div className="leading-tight">
                          <div className="text-[13px] font-medium">{m.name}{m.id === me.id && ' (you)'}</div>
                          <div className="text-xs text-muted-foreground">{m.email}</div>
                        </div>
                      </div>
                    </TD>
                    <TD><Badge tone={m.role === 'brand_admin' ? 'solid' : 'neutral'}>{roleLabel[m.role as keyof typeof roleLabel]}</Badge></TD>
                    <TD className="text-[13px] text-muted-foreground">{fmtDate(m.joinedAt)}</TD>
                    {admin && (
                      <TD className="text-right">
                        {m.role === 'brand_analyst' && (
                          <Button variant="ghost" size="xs" onClick={() => act(`/api/brand/workspace/members/${m.id}`, `${m.name} was removed.`)}><UserMinus /> Remove</Button>
                        )}
                      </TD>
                    )}
                  </TR>
                ))}
              </TBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Analyst invites</CardTitle>
            <CardDescription>Invites expire after 72 hours. The person accepts from "For brands" after signing in with the invited email.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {admin && (
              <form onSubmit={invite} className="flex gap-2">
                <Input type="email" required placeholder="colleague@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
                <Button type="submit"><UserPlus /> Invite</Button>
              </form>
            )}
            {data.invites.length === 0 ? (
              <EmptyState title="No invites yet" className="py-6" />
            ) : (
              <Table>
                <THead>
                  <TR>
                    <TH>Email</TH>
                    <TH>Status</TH>
                    <TH>Expires</TH>
                    {admin && <TH />}
                  </TR>
                </THead>
                <TBody>
                  {data.invites.map((i: any) => (
                    <TR key={i.id}>
                      <TD className="text-[13px]">{i.email}</TD>
                      <TD><Badge tone={inviteTone[i.state as keyof typeof inviteTone]}>{i.state}</Badge></TD>
                      <TD className="whitespace-nowrap text-[13px] text-muted-foreground">{new Date(i.expiresAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</TD>
                      {admin && (
                        <TD className="whitespace-nowrap text-right">
                          {i.link && (
                            <>
                              <Button variant="ghost" size="xs" onClick={() => copy(i.link)}><Copy /> Link</Button>
                              <Button variant="ghost" size="xs" onClick={() => act(`/api/brand/workspace/invites/${i.id}`, 'Invite revoked.')}><X /> Revoke</Button>
                            </>
                          )}
                        </TD>
                      )}
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
