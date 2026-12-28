import { useState } from 'react';
import { Check, Eye, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { api, jsonBody, taka } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { EmptyState, PageHeader } from '@/components/ui/misc';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { fmtDate, isBrandAdmin, LoadError, ReadOnlyNotice, useApi, type BrandPageProps } from './shared';

const statusTone = { New: 'danger', Acknowledged: 'warning', Resolved: 'success' } as const;
const CHANNELS = ['online marketplace', 'brand website', 'physical shop'];
const REGIONS = ['Dhaka', 'Chattogram', 'Khulna', 'Rajshahi', 'Sylhet'];

/**
 * B4: MAP / MSRP rules per variant and the violations found in verified seller prices.
 * Violations move New → Acknowledged → Resolved; the same breach is never listed twice.
 */
export function CompliancePage({ me, flash }: BrandPageProps) {
  const [filters, setFilters] = useState({ status: 'open', channel: '', region: '', kind: '' });
  const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
  const violations = useApi<any>(`/api/brand/compliance/violations?${qs}`);
  const rules = useApi<any[]>('/api/brand/compliance/rules');
  const [editing, setEditing] = useState<any | null>(null);
  const [moving, setMoving] = useState<null | { v: any; status: 'Acknowledged' | 'Resolved' }>(null);
  const [note, setNote] = useState('');
  const admin = isBrandAdmin(me);

  const scan = async () => {
    const { ok, data, error } = await api('/api/brand/compliance/scan', { method: 'POST' });
    flash(ok ? 'success' : 'danger', ok ? `Checked ${data.rulesChecked} rules: ${data.created} new, ${data.updated} still breaking, ${data.cleared} cleared.` : error);
    violations.reload();
    rules.reload();
  };
  const move = async () => {
    if (!moving) return;
    const { ok, error } = await api(`/api/brand/compliance/violations/${moving.v.id}`, jsonBody('PATCH', { status: moving.status, note: note || undefined }));
    flash(ok ? 'success' : 'danger', ok ? `Marked ${moving.status.toLowerCase()}.` : error);
    if (ok) {
      setMoving(null);
      setNote('');
      violations.reload();
      rules.reload();
    }
  };
  const saveRule = async () => {
    const body = { minAdvertisedPrice: editing.map === '' ? null : Number(editing.map), msrp: editing.msrp === '' ? null : Number(editing.msrp), active: editing.active };
    const { ok, error } = await api(`/api/brand/compliance/rules/${editing.variantId}`, jsonBody('PUT', body));
    flash(ok ? 'success' : 'danger', ok ? 'Rule saved. Run a check to apply it now (it also runs every hour).' : error);
    if (ok) {
      setEditing(null);
      rules.reload();
    }
  };
  const deleteRule = async (variantId: number) => {
    const { ok, error } = await api(`/api/brand/compliance/rules/${variantId}`, { method: 'DELETE' });
    flash(ok ? 'success' : 'danger', ok ? 'Rule removed.' : error);
    if (ok) rules.reload();
  };

  const counts = violations.data?.counts ?? { New: 0, Acknowledged: 0, Resolved: 0 };
  const set = (k: keyof typeof filters) => (e: { target: { value: string } }) => setFilters({ ...filters, [k]: e.target.value });

  return (
    <div>
      <PageHeader
        title="Price compliance"
        description="A violation is a verified seller price below your minimum advertised price (MAP) or above your MSRP. Your team is notified when a new one appears."
        actions={<Button variant="outline" size="sm" onClick={scan}><RefreshCw /> Check now</Button>}
      />
      <ReadOnlyNotice me={me} what="MAP rules" />
      <LoadError error={violations.error} />

      <div className="mb-6 grid grid-cols-3 gap-4 sm:max-w-xl">
        {(['New', 'Acknowledged', 'Resolved'] as const).map((s) => (
          <Card key={s} className="p-4">
            <div className="text-xs text-muted-foreground">{s}</div>
            <div className="tabular mt-1 text-xl font-semibold">{counts[s]}</div>
          </Card>
        ))}
      </div>

      <Tabs defaultValue="violations">
        <TabsList>
          <TabsTrigger value="violations">Violations</TabsTrigger>
          <TabsTrigger value="rules">MAP rules</TabsTrigger>
        </TabsList>

        <TabsContent value="violations">
          <Card>
            <CardContent className="space-y-3 px-2 pb-2 pt-4">
              <div className="flex flex-wrap gap-2 px-3">
                <Select value={filters.status} onChange={set('status')} className="w-40">
                  <option value="open">Open (New + Ack.)</option>
                  <option value="New">New</option>
                  <option value="Acknowledged">Acknowledged</option>
                  <option value="Resolved">Resolved</option>
                  <option value="">All</option>
                </Select>
                <Select value={filters.channel} onChange={set('channel')} className="w-48">
                  <option value="">All channels</option>
                  {CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}
                </Select>
                <Select value={filters.region} onChange={set('region')} className="w-40">
                  <option value="">All regions</option>
                  {REGIONS.map((r) => <option key={r}>{r}</option>)}
                </Select>
                <Select value={filters.kind} onChange={set('kind')} className="w-40">
                  <option value="">Any rule</option>
                  <option value="below_map">Below MAP</option>
                  <option value="above_msrp">Above MSRP</option>
                </Select>
              </div>
              {(violations.data?.violations ?? []).length === 0 ? (
                <EmptyState icon={ShieldCheck} title="No violations match" description="Every verified seller price follows your rules." />
              ) : (
                <Table>
                  <THead>
                    <TR>
                      <TH>Product</TH>
                      <TH>Seller</TH>
                      <TH>Rule</TH>
                      <TH className="text-right">Price</TH>
                      <TH className="text-right">Limit</TH>
                      <TH className="text-right">Gap</TH>
                      <TH>Status</TH>
                      <TH>Last seen</TH>
                      <TH />
                    </TR>
                  </THead>
                  <TBody>
                    {violations.data.violations.map((v: any) => (
                      <TR key={v.id}>
                        <TD className="text-[13px]">
                          <div className="font-medium">{v.productName}</div>
                          <div className="text-xs text-muted-foreground">{v.variant}</div>
                        </TD>
                        <TD className="text-[13px]">
                          {v.store}
                          <div className="text-xs capitalize text-muted-foreground">{v.channel} · {v.region}</div>
                        </TD>
                        <TD><Badge tone="outline">{v.kind === 'below_map' ? 'Below MAP' : 'Above MSRP'}</Badge></TD>
                        <TD className="tabular text-right font-semibold">{taka(v.observedPrice)}</TD>
                        <TD className="tabular text-right text-muted-foreground">{taka(v.threshold)}</TD>
                        <TD className="tabular text-right">{v.gapPercent > 0 ? '+' : ''}{v.gapPercent}%</TD>
                        <TD>
                          <div className="flex flex-col items-start gap-1">
                            <Badge tone={statusTone[v.status as keyof typeof statusTone]}>{v.status}</Badge>
                            {!v.stillBreaking && v.status !== 'Resolved' && <span className="text-[11px] text-emerald-700">Price fixed since</span>}
                          </div>
                        </TD>
                        <TD className="text-[13px] text-muted-foreground" title={v.note ?? undefined}>{fmtDate(v.lastSeenAt)}</TD>
                        <TD className="whitespace-nowrap text-right">
                          {v.status === 'New' && <Button variant="ghost" size="xs" onClick={() => setMoving({ v, status: 'Acknowledged' })}><Eye /> Acknowledge</Button>}
                          {v.status !== 'Resolved' && <Button variant="ghost" size="xs" onClick={() => setMoving({ v, status: 'Resolved' })}><Check /> Resolve</Button>}
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="rules">
          <Card>
            <CardHeader>
              <CardTitle>Rules per variant</CardTitle>
              <CardDescription>Leave a limit empty to not use it. Your own brand-declared prices are never treated as violations.</CardDescription>
            </CardHeader>
            <CardContent className="px-2 pb-2">
              <Table>
                <THead>
                  <TR>
                    <TH>Variant</TH>
                    <TH>SKU</TH>
                    <TH className="text-right">MAP</TH>
                    <TH className="text-right">MSRP</TH>
                    <TH>State</TH>
                    <TH className="text-right">Open</TH>
                    {admin && <TH />}
                  </TR>
                </THead>
                <TBody>
                  {(rules.data ?? []).map((r) => (
                    <TR key={r.variantId}>
                      <TD className="text-[13px]">{r.productName} <span className="text-muted-foreground">· {r.variant}</span></TD>
                      <TD className="font-mono text-xs">{r.sku ?? '—'}</TD>
                      <TD className="tabular text-right">{taka(r.rule?.minAdvertisedPrice)}</TD>
                      <TD className="tabular text-right">{taka(r.rule?.msrp)}</TD>
                      <TD>{r.rule ? <Badge tone={r.rule.active ? 'success' : 'outline'}>{r.rule.active ? 'Active' : 'Paused'}</Badge> : <span className="text-xs text-muted-foreground">No rule</span>}</TD>
                      <TD className="tabular text-right">{r.openViolations || ''}</TD>
                      {admin && (
                        <TD className="whitespace-nowrap text-right">
                          <Button variant="ghost" size="xs" onClick={() => setEditing({ ...r, map: r.rule?.minAdvertisedPrice ?? '', msrp: r.rule?.msrp ?? r.catalogMsrp ?? '', active: r.rule?.active ?? true })}>{r.rule ? 'Edit' : 'Add rule'}</Button>
                          {r.rule && <Button variant="ghost" size="xs" onClick={() => deleteRule(r.variantId)}><Trash2 /></Button>}
                        </TD>
                      )}
                    </TR>
                  ))}
                </TBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>MAP rule</DialogTitle>
            <DialogDescription>{editing?.productName} · {editing?.variant}</DialogDescription>
          </DialogHeader>
          {editing && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Minimum advertised price (৳)"><Input type="number" min={0} value={editing.map} onChange={(e) => setEditing({ ...editing, map: e.target.value })} /></Field>
              <Field label="MSRP ceiling (৳)"><Input type="number" min={0} value={editing.msrp} onChange={(e) => setEditing({ ...editing, msrp: e.target.value })} /></Field>
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input type="checkbox" className="size-4 accent-zinc-900" checked={editing.active} onChange={(e) => setEditing({ ...editing, active: e.target.checked })} /> Rule is active
              </label>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button onClick={saveRule}>Save rule</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!moving} onOpenChange={(o) => !o && setMoving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mark as {moving?.status.toLowerCase()}</DialogTitle>
            <DialogDescription>{moving?.v.productName} at {moving?.v.store}</DialogDescription>
          </DialogHeader>
          <Field label="Note (optional)"><Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Asked the seller to fix the price." /></Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMoving(null)}>Cancel</Button>
            <Button onClick={move}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
