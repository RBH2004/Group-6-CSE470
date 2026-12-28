import { useState } from 'react';
import { Activity, Database, RefreshCw, ShieldAlert, Users } from 'lucide-react';
import { api, jsonBody, type Flash, type Me } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { Notice, PageHeader, Progress } from '@/components/ui/misc';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { KpiCard, LoadError, num, useApi } from '../brand/shared';

const FLAG_LABELS: Record<string, string> = {
  price_outlier: 'Price far from median',
  anomaly: 'Statistical outlier',
  dispute: 'Disputed price',
  burst: 'Submission burst',
  collusion: 'Mutual confirmations',
  match: 'Unclear product match',
};

/** P9 – platform health (plain counts on the database) and user roles. */
export function AdminDashboardPage({ me, flash, onOpen }: { me: Me; flash: Flash; onOpen: (page: 'moderation' | 'brand-approvals' | 'master-data' | 'audit' | 'matching') => void }) {
  const { data: h, error, reload, loading } = useApi<any>('/api/admin/health');
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const users = useApi<any[]>(`/api/admin/users?${new URLSearchParams({ ...(q ? { q } : {}), ...(role ? { role } : {}) }).toString()}`);
  const [changing, setChanging] = useState<any | null>(null);
  const [reason, setReason] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const changeRole = async () => {
    const to = changing.role === 'customer' ? 'moderator' : 'customer';
    const { ok, error } = await api(`/api/admin/users/${changing.id}/role`, jsonBody('POST', { role: to, reason }));
    flash(ok ? 'success' : 'danger', ok ? `${changing.name} is now a ${to}.` : error);
    if (ok) {
      setChanging(null);
      setReason('');
      users.reload();
      reload();
    }
  };

  const refreshForecasts = async () => {
    setRefreshing(true);
    const { ok, data, error } = await api('/api/forecasts/refresh', { method: 'POST' });
    setRefreshing(false);
    flash(ok ? 'success' : 'danger', ok ? `Forecasts refreshed for ${data.forecast} variants (${data.skipped} without enough data).` : error);
    reload();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Admin dashboard"
        description="Live platform health. Every number is a direct count on the database."
        actions={<Button variant="outline" size="sm" onClick={reload} disabled={loading}><RefreshCw /> Refresh</Button>}
      />
      <LoadError error={error} />
      {h && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard label="Price coverage" value={`${h.coverage.pct ?? 0}%`} hint={`${num(h.coverage.variantsWithRecentVerifiedPrice)} of ${num(h.coverage.totalVariants)} variants have a verified price in ${h.windowDays} days`} />
            <KpiCard label="Verification rate" value={h.verification.pct === null ? '—' : `${h.verification.pct}%`} hint={`${h.verification.verified} verified / ${h.verification.rejected} rejected (${h.windowDays} days) · ${h.verification.pending} pending`} />
            <KpiCard label="Open moderation cases" value={h.moderation.totalOpenCases} hint={`${h.moderation.openFlags} flags · ${h.moderation.openReviewReports} reports · ${h.moderation.escalatedConcerns} concerns · ${h.moderation.openAppeals} appeals`} />
            <KpiCard label="Pending brand applications" value={h.pendingBrandApplications} hint={<button className="underline" onClick={() => onOpen('brand-approvals')}>Review applications</button>} />
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2"><ShieldAlert className="size-4" /> Open flags by kind</CardTitle></CardHeader>
              <CardContent className="space-y-2.5">
                {Object.keys(h.moderation.flagsByKind).length === 0 && <p className="text-sm text-muted-foreground">No open flags.</p>}
                {Object.entries(h.moderation.flagsByKind).map(([k, n]) => (
                  <div key={k}>
                    <div className="flex justify-between text-[13px]"><span>{FLAG_LABELS[k] ?? k}</span><span className="tabular font-medium">{n as number}</span></div>
                    <Progress value={((n as number) / Math.max(1, h.moderation.openFlags)) * 100} className="mt-1" />
                  </div>
                ))}
                <Button variant="outline" size="xs" onClick={() => onOpen('moderation')}>Open the console</Button>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2"><Activity className="size-4" /> Activity & engines</CardTitle></CardHeader>
              <CardContent className="space-y-1.5 text-[13px]">
                <Row label="Prices recorded, last 7 days" value={num(h.activity.observationsLast7Days)} />
                <Row label="Submissions, last 7 days" value={num(h.activity.submissionsLast7Days)} />
                <Row label="Listing matches waiting" value={<button className="underline" onClick={() => onOpen('matching')}>{h.matching.pendingReview}</button>} />
                <Row label="Forecasts stored" value={num(h.forecasts.variants)} />
                <Row label="Python ML service" value={<Badge tone={h.pythonService.status === 'online' ? 'success' : 'warning'}>{h.pythonService.status}</Badge>} />
                <Row label="Audit chain" value={h.auditChain ? <Badge tone={h.auditChain.valid ? 'success' : 'danger'}>{h.auditChain.valid ? `intact (${h.auditChain.checked})` : `broken at #${h.auditChain.brokenAt}`}</Badge> : '—'} />
                <div className="flex gap-2 pt-1">
                  <Button variant="outline" size="xs" onClick={refreshForecasts} disabled={refreshing}>Refresh forecasts</Button>
                  <Button variant="outline" size="xs" onClick={() => onOpen('audit')}>Audit log</Button>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2"><Database className="size-4" /> Master data & users</CardTitle></CardHeader>
              <CardContent className="space-y-1.5 text-[13px]">
                <Row label="Active stores" value={h.masterData.activeStores} />
                <Row label="Deactivated stores" value={h.masterData.inactiveStores} />
                <Row label="Store listings" value={num(h.masterData.listings)} />
                {Object.entries(h.users.byRole).map(([r, n]) => <Row key={r} label={`Users: ${r.replace('_', ' ')}`} value={n as number} />)}
                <Row label="Deleted (anonymized) accounts" value={h.users.deleted} />
                <Button variant="outline" size="xs" className="mt-1" onClick={() => onOpen('master-data')}>Manage master data</Button>
              </CardContent>
            </Card>
          </div>
        </>
      )}

      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Users className="size-4" /> Users and roles</CardTitle>
          <CardDescription>Switch customers and moderators. Brand roles come from brand verification; admin is never granted here.</CardDescription>
        </CardHeader>
        <div className="flex flex-wrap gap-2 px-5 pb-4">
          <Input className="w-64" placeholder="Search name or email" value={q} onChange={(e) => setQ(e.target.value)} />
          <Select className="w-44" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">All roles</option>
            {['customer', 'moderator', 'brand_admin', 'brand_analyst', 'admin'].map((r) => <option key={r} value={r}>{r.replace('_', ' ')}</option>)}
          </Select>
        </div>
        <Table wrapperClassName="max-h-96">
          <THead><TR className="hover:bg-transparent"><TH>Name</TH><TH>Email</TH><TH>Role</TH><TH>Level</TH><TH className="text-right">Trust</TH><TH /></TR></THead>
          <TBody className="text-[13px]">
            {(users.data ?? []).map((u) => (
              <TR key={u.id}>
                <TD className="font-medium">{u.name}{u.deleted && <Badge tone="outline" className="ml-1">deleted</Badge>}</TD>
                <TD className="text-muted-foreground">{u.email}</TD>
                <TD className="capitalize">{u.role.replace('_', ' ')}</TD>
                <TD>{u.level}</TD>
                <TD className="tabular text-right">{Number(u.trustScore).toFixed(2)}</TD>
                <TD className="text-right">
                  {(u.role === 'customer' || u.role === 'moderator') && !u.deleted && u.id !== me.id && (
                    <Button size="xs" variant="outline" onClick={() => setChanging(u)}>{u.role === 'customer' ? 'Make moderator' : 'Make customer'}</Button>
                  )}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>

      <Dialog open={!!changing} onOpenChange={(o) => !o && setChanging(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{changing?.role === 'customer' ? `Make ${changing?.name} a moderator?` : `Make ${changing?.name} a customer?`}</DialogTitle>
            <DialogDescription>The change and your reason are written to the audit log.</DialogDescription>
          </DialogHeader>
          <Field label="Reason"><Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setChanging(null)}>Cancel</Button>
            <Button disabled={reason.trim().length < 5} onClick={changeRole}>Change role</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {!h && !error && <Notice>Loading…</Notice>}
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular font-medium">{value}</span>
    </div>
  );
}
