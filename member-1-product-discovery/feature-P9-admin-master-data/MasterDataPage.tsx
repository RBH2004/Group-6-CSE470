import { useState } from 'react';
import { Archive, ArchiveRestore, Plus, Trash2 } from 'lucide-react';
import { api, jsonBody, taka, type Flash } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { Notice, PageHeader } from '@/components/ui/misc';
import { Segmented } from '@/components/ui/tabs';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { LoadError, useApi } from '../brand/shared';

type MasterType = 'categories' | 'units' | 'regions' | 'channels' | 'stores';
const TYPES: Array<{ value: MasterType; label: string; usedBy: string }> = [
  { value: 'categories', label: 'Categories', usedBy: 'products' },
  { value: 'units', label: 'Units', usedBy: 'variants' },
  { value: 'regions', label: 'Regions', usedBy: 'stores' },
  { value: 'channels', label: 'Channels', usedBy: 'stores' },
  { value: 'stores', label: 'Stores', usedBy: 'listings' },
];

/**
 * P9 – master data. Forms across the app only offer active values.
 * Deactivate hides a value from new submissions and forms but keeps its price history;
 * delete only works while nothing uses it.
 */
export function MasterDataPage({ flash }: { flash: Flash }) {
  const [type, setType] = useState<MasterType>('stores');
  const { data, error, reload } = useApi<any[]>(`/api/admin/master/${type}`);
  const options = useApi<any>('/api/master-data/options');
  const [editing, setEditing] = useState<any | null>(null);
  const [form, setForm] = useState<Record<string, any>>({});
  const [toggling, setToggling] = useState<any | null>(null);
  const [reason, setReason] = useState('');
  const meta = TYPES.find((t) => t.value === type)!;

  const openForm = (row: any | null) => {
    setEditing(row ?? {});
    setForm(row ? { name: row.name, code: row.code, dimension: row.dimension, toBase: row.toBase, kind: row.kind, channelId: row.channelId, regionId: row.regionId, deliveryFee: row.deliveryFee } : { dimension: 'mass', kind: 'in_store', deliveryFee: 0 });
  };

  const save = async () => {
    const body = Object.fromEntries(Object.entries(form).filter(([, v]) => v !== undefined && v !== ''));
    const { ok, error } = await api(editing?.id ? `/api/admin/master/${type}/${editing.id}` : `/api/admin/master/${type}`, jsonBody(editing?.id ? 'PATCH' : 'POST', body));
    flash(ok ? 'success' : 'danger', ok ? 'Saved.' : error);
    if (ok) {
      setEditing(null);
      reload();
      options.reload();
    }
  };

  const toggle = async () => {
    const { ok, error } = await api(`/api/admin/master/${type}/${toggling.id}/active`, jsonBody('POST', { active: !toggling.active, reason }));
    flash(ok ? 'success' : 'danger', ok ? (toggling.active ? `${toggling.name ?? toggling.code} deactivated. Its history is kept.` : 'Reactivated.') : error);
    if (ok) {
      setToggling(null);
      setReason('');
      reload();
      options.reload();
    }
  };

  const remove = async (row: any) => {
    const { ok, error } = await api(`/api/admin/master/${type}/${row.id}`, { method: 'DELETE' });
    flash(ok ? 'success' : 'danger', ok ? 'Deleted.' : error);
    if (ok) reload();
  };

  const field = (key: string) => ({ value: form[key] ?? '', onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [key]: e.target.value })) });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Master data"
        description="The values every form uses. Deactivating hides a value from new submissions, feed uploads and listing imports, but keeps its history. Delete only works while nothing uses the value."
        actions={<Button size="sm" onClick={() => openForm(null)}><Plus /> Add {meta.label.toLowerCase().replace(/ies$/, 'y').replace(/s$/, '')}</Button>}
      />
      <Segmented<MasterType> value={type} onChange={setType} options={TYPES.map((t) => ({ value: t.value, label: t.label }))} />
      <LoadError error={error} />
      <Card className="overflow-hidden">
        <Table wrapperClassName="max-h-[600px]">
          <THead>
            <TR className="hover:bg-transparent">
              <TH>{type === 'units' ? 'Code' : 'Name'}</TH>
              {type === 'units' && <><TH>Name</TH><TH>Dimension</TH><TH className="text-right">Base units</TH></>}
              {type === 'channels' && <TH>Kind</TH>}
              {type === 'stores' && <><TH>Channel</TH><TH>Region</TH><TH className="text-right">Delivery</TH></>}
              <TH className="text-right">Used by</TH>
              <TH>Status</TH>
              <TH />
            </TR>
          </THead>
          <TBody className="text-[13px]">
            {(data ?? []).map((row) => (
              <TR key={row.id} className={row.active ? '' : 'opacity-60'}>
                <TD className="font-medium">{type === 'units' ? row.code : row.name}</TD>
                {type === 'units' && <><TD>{row.name}</TD><TD className="capitalize">{row.dimension}</TD><TD className="tabular text-right">{row.toBase}</TD></>}
                {type === 'channels' && <TD>{row.kind === 'online' ? 'Online' : 'In store'}</TD>}
                {type === 'stores' && <><TD className="capitalize">{row.channel?.name}</TD><TD>{row.region?.name}</TD><TD className="tabular text-right">{row.deliveryFee ? taka(row.deliveryFee) : '—'}</TD></>}
                <TD className="tabular text-right">{row.usage} {meta.usedBy}</TD>
                <TD><Badge tone={row.active ? 'success' : 'outline'}>{row.active ? 'Active' : 'Inactive'}</Badge></TD>
                <TD className="whitespace-nowrap text-right">
                  <Button size="xs" variant="ghost" onClick={() => openForm(row)}>Edit</Button>
                  <Button size="xs" variant="ghost" onClick={() => { setToggling(row); setReason(''); }}>{row.active ? <><Archive /> Deactivate</> : <><ArchiveRestore /> Reactivate</>}</Button>
                  {row.usage === 0 && <Button size="xs" variant="ghost" onClick={() => remove(row)} aria-label="Delete"><Trash2 /></Button>}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing?.id ? 'Edit' : 'Add'} {meta.label.toLowerCase()}</DialogTitle>
            <DialogDescription>Stores can only use active channels and regions.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            {type === 'units' && <Field label="Code" hint="Lowercase, e.g. kg"><Input {...field('code')} /></Field>}
            <Field label="Name"><Input {...field('name')} /></Field>
            {type === 'units' && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Dimension">
                  <Select {...field('dimension')}><option value="mass">Mass (g)</option><option value="volume">Volume (ml)</option><option value="count">Count (piece)</option></Select>
                </Field>
                <Field label="Size in base units" hint="kg = 1000"><Input type="number" {...field('toBase')} /></Field>
              </div>
            )}
            {type === 'channels' && (
              <Field label="Kind"><Select {...field('kind')}><option value="online">Online</option><option value="in_store">In store</option></Select></Field>
            )}
            {type === 'stores' && (
              <div className="grid grid-cols-3 gap-3">
                <Field label="Channel">
                  <Select {...field('channelId')}><option value="">Choose…</option>{(options.data?.channels ?? []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
                </Field>
                <Field label="Region">
                  <Select {...field('regionId')}><option value="">Choose…</option>{(options.data?.regions ?? []).map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>
                </Field>
                <Field label="Delivery (৳)"><Input type="number" min={0} {...field('deliveryFee')} /></Field>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button onClick={save}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!toggling} onOpenChange={(o) => !o && setToggling(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{toggling?.active ? 'Deactivate' : 'Reactivate'} {toggling?.name ?? toggling?.code}?</DialogTitle>
            <DialogDescription>
              {toggling?.active ? `It disappears from new submissions and forms. Its ${toggling?.usage} ${meta.usedBy} and all past prices stay.` : 'It becomes available in forms again.'}
            </DialogDescription>
          </DialogHeader>
          {toggling?.active && type === 'stores' && <Notice tone="warning">Shoppers can no longer submit prices for this store.</Notice>}
          <Field label="Reason (saved to the audit log)"><Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setToggling(null)}>Cancel</Button>
            <Button variant={toggling?.active ? 'destructive' : 'default'} disabled={reason.trim().length < 5} onClick={toggle}>{toggling?.active ? 'Deactivate' : 'Reactivate'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
