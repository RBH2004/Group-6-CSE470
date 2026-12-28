import { Fragment, useEffect, useState } from 'react';
import { Fingerprint, ScrollText, ShieldAlert, ShieldCheck } from 'lucide-react';
import { api } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field, Input, Select } from '@/components/ui/form';
import { EmptyState, Notice, PageHeader } from '@/components/ui/misc';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { useApi } from '../brand/shared';

const when = (d: string) => new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** P8 – read-only, hash-chained audit log. Filters: user, entity, action, date range. No edit or delete exists. */
export function AuditLogPage() {
  const users = useApi<any[]>('/api/admin/users');
  const [filters, setFilters] = useState({ actorId: '', entityType: '', entityId: '', action: '', from: '', to: '' });
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any>(null);
  const [chain, setChain] = useState<any>(null);
  const [open, setOpen] = useState<number | null>(null);

  const load = async () => {
    const params = new URLSearchParams(Object.entries(filters).filter(([, v]) => v) as Array<[string, string]>);
    params.set('page', String(page));
    const { ok, data } = await api(`/api/audit?${params.toString()}`);
    if (ok) setData(data);
  };
  useEffect(() => {
    load();
  }, [filters, page]);

  const verify = async () => {
    const { ok, data } = await api('/api/audit/verify');
    if (ok) setChain(data);
  };

  const set = (key: keyof typeof filters) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setPage(1);
    setFilters((f) => ({ ...f, [key]: e.target.value }));
  };
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Audit log"
        description="Every important change: submissions, votes, moderation decisions, trust changes, imports, master data, roles and privacy requests. Entries cannot be edited or deleted, and each one carries the hash of the one before it."
        actions={<Button variant="outline" size="sm" onClick={verify}><Fingerprint /> Verify hash chain</Button>}
      />
      {chain && (
        <Notice tone={chain.valid ? 'success' : 'danger'} icon={chain.valid ? ShieldCheck : ShieldAlert}>
          {chain.valid ? `All ${chain.checked} entries verified: nothing was changed or removed.` : `The chain breaks at entry #${chain.brokenAt}: ${chain.reason}`}
        </Notice>
      )}
      <Card className="grid gap-3 p-4 sm:grid-cols-3 lg:grid-cols-6">
        <Field label="User">
          <Select value={filters.actorId} onChange={set('actorId')}>
            <option value="">Anyone</option>
            {(users.data ?? []).filter((u) => !u.deleted).map((u) => <option key={u.id} value={u.id}>{u.name} ({u.role})</option>)}
          </Select>
        </Field>
        <Field label="Entity">
          <Select value={filters.entityType} onChange={set('entityType')}>
            <option value="">Any</option>
            {(data?.filters.entityTypes ?? []).map((t: string) => <option key={t} value={t}>{t}</option>)}
          </Select>
        </Field>
        <Field label="Entity id"><Input value={filters.entityId} onChange={set('entityId')} placeholder="e.g. 18" /></Field>
        <Field label="Action">
          <Select value={filters.action} onChange={set('action')}>
            <option value="">Any</option>
            {(data?.filters.actions ?? []).map((t: string) => <option key={t} value={t}>{t}</option>)}
          </Select>
        </Field>
        <Field label="From"><Input type="date" value={filters.from} onChange={set('from')} /></Field>
        <Field label="To"><Input type="date" value={filters.to} onChange={set('to')} /></Field>
      </Card>

      <Card className="overflow-hidden">
        {data && data.entries.length === 0 ? (
          <EmptyState icon={ScrollText} title="No entries match these filters" />
        ) : (
          <Table wrapperClassName="max-h-[620px]">
            <THead>
              <TR className="hover:bg-transparent">
                <TH>When</TH>
                <TH>Who</TH>
                <TH>Action</TH>
                <TH>Entity</TH>
                <TH>Summary</TH>
                <TH>Hash</TH>
              </TR>
            </THead>
            <TBody className="text-[13px]">
              {(data?.entries ?? []).map((e: any) => (
                <Fragment key={e.id}>
                  <TR className="cursor-pointer" onClick={() => setOpen(open === e.id ? null : e.id)}>
                    <TD className="tabular whitespace-nowrap text-muted-foreground">{when(e.at)}</TD>
                    <TD className="whitespace-nowrap">{e.actor.name} <span className="text-xs text-muted-foreground">{e.actor.role}</span></TD>
                    <TD><Badge tone="outline">{e.action}</Badge></TD>
                    <TD className="whitespace-nowrap">{e.entityType}{e.entityId ? ` #${e.entityId}` : ''}</TD>
                    <TD className="max-w-md">{e.summary}</TD>
                    <TD><code className="text-xs text-muted-foreground">{e.hash}</code></TD>
                  </TR>
                  {open === e.id && e.details && (
                    <TR className="hover:bg-transparent">
                      <TD colSpan={6}><pre className="max-h-48 overflow-auto rounded-lg bg-muted/60 p-3 text-xs">{JSON.stringify(e.details, null, 2)}</pre></TD>
                    </TR>
                  )}
                </Fragment>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      {data && (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>{data.total} entries · page {data.page} of {pages}</span>
          <div className="flex gap-2">
            <Button variant="outline" size="xs" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
            <Button variant="outline" size="xs" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </div>
        </div>
      )}
    </div>
  );
}
