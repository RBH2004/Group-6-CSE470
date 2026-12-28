import { useEffect, useState } from 'react';
import { Bell, BellOff, Check, Mail, Pause, Pencil, Play, RefreshCw, Trash2, X } from 'lucide-react';
import { api, isModeratorRole, jsonBody, taka, type Flash, type Me } from '../api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/form';
import { EmptyState, PageHeader } from '@/components/ui/misc';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { SignInPrompt } from '@/pages/SignInPrompt';
import { cn } from '@/lib/utils';

interface Alert {
  id: number;
  productName: string;
  targetPrice: number | null;
  percentageDrop: number | null;
  baselinePrice: number | null;
  threshold: number | null;
  currentVerifiedPrice: number | null;
  status: 'Armed' | 'Triggered' | 'Paused';
  active: boolean;
  lastTriggeredAt: string | null;
  lastCheckedAt: string | null;
}

interface NotificationItem {
  id: number;
  kind: string;
  title: string;
  body: string;
  read: boolean;
  emailed: boolean;
  createdAt: string;
}

const statusTone = { Armed: 'success', Triggered: 'danger', Paused: 'outline' } as const;

/** My price alerts (edit / pause / delete) and my in-app notifications. */
export function WatchlistView({ me, flash, onChanged, onSignIn, onBrowse }: { me: Me | null; flash: Flash; onChanged: () => void; onSignIn?: () => void; onBrowse?: () => void }) {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [editing, setEditing] = useState<{ id: number; mode: 'target' | 'percent'; value: number } | null>(null);

  const load = async () => {
    if (!me) return;
    const [a, n] = await Promise.all([api<Alert[]>('/api/watchlist'), api<{ items: NotificationItem[] }>('/api/notifications')]);
    if (a.ok) setAlerts(a.data);
    if (n.ok) setNotifications(n.data.items);
    onChanged();
  };

  useEffect(() => {
    load();
  }, [me?.id]);

  const patch = async (id: number, body: object, message: string) => {
    const { ok, error } = await api(`/api/watchlist/${id}`, jsonBody('PATCH', body));
    flash(ok ? 'success' : 'danger', ok ? message : error);
    if (ok) {
      setEditing(null);
      load();
    }
  };

  const remove = async (id: number) => {
    const { ok, error } = await api(`/api/watchlist/${id}`, { method: 'DELETE' });
    flash(ok ? 'success' : 'danger', ok ? 'Alert deleted.' : error);
    load();
  };

  const runCheck = async () => {
    const { ok, data, error } = await api('/api/watchlist/run-check', { method: 'POST' });
    flash(ok ? 'info' : 'danger', ok ? `Checked ${data.checked} alerts: ${data.fired} fired, ${data.rearmed} re-armed.` : error);
    load();
  };

  const readAll = async () => {
    await api('/api/notifications/read-all', { method: 'POST' });
    load();
  };

  if (!me) return <SignInPrompt icon={Bell} text="Sign in to see your price alerts" description="Set alerts from any product page and get notified when verified prices drop." onSignIn={onSignIn} />;

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <div>
      <PageHeader
        title="Price alerts"
        description="Alerts are checked every 15 minutes against verified prices only. An alert fires once, then re-arms when the price goes back above your threshold."
        actions={
          <>
            {isModeratorRole(me) && <Button variant="outline" size="sm" onClick={runCheck}><RefreshCw /> Run check now</Button>}
            {onBrowse && <Button size="sm" onClick={onBrowse}><Bell /> Add alert</Button>}
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card className="self-start overflow-hidden">
          <CardHeader className="pb-4">
            <CardTitle>Watchlist</CardTitle>
            <CardDescription>{alerts.length} alert{alerts.length === 1 ? '' : 's'}</CardDescription>
          </CardHeader>
          {alerts.length === 0 ? (
            <EmptyState icon={BellOff} title="No alerts yet" description='Open a product and press "Set price alert".' className="border-t border-border" />
          ) : (
            <Table wrapperClassName="border-t border-border">
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>Product</TH>
                  <TH>Alert when</TH>
                  <TH className="text-right">Lowest verified</TH>
                  <TH>Status</TH>
                  <TH className="text-right"><span className="sr-only">Actions</span></TH>
                </TR>
              </THead>
              <TBody>
                {alerts.map((a) => (
                  <TR key={a.id}>
                    <TD className="font-medium">{a.productName}</TD>
                    <TD className="text-[13px]">
                      {editing?.id === a.id ? (
                        <div className="flex items-center gap-1.5">
                          <Select className="w-24" value={editing.mode} onChange={(e) => setEditing({ ...editing, mode: e.target.value as any })}>
                            <option value="target">৳ ≤</option>
                            <option value="percent">% drop</option>
                          </Select>
                          <Input type="number" className="tabular w-24" value={editing.value} onChange={(e) => setEditing({ ...editing, value: Number(e.target.value) })} />
                          <Button size="icon-sm" onClick={() => patch(a.id, editing.mode === 'target' ? { targetPrice: editing.value } : { percentageDrop: editing.value }, 'Alert updated and re-armed.')} aria-label="Save"><Check /></Button>
                          <Button size="icon-sm" variant="ghost" onClick={() => setEditing(null)} aria-label="Cancel"><X /></Button>
                        </div>
                      ) : a.targetPrice !== null ? (
                        <span className="tabular">Price ≤ {taka(a.targetPrice)}</span>
                      ) : (
                        <span className="tabular">{a.percentageDrop}% below {taka(a.baselinePrice)} <span className="text-muted-foreground">(≤ {taka(a.threshold)})</span></span>
                      )}
                    </TD>
                    <TD className="tabular text-right font-medium">{taka(a.currentVerifiedPrice)}</TD>
                    <TD><Badge tone={statusTone[a.status]}>{a.status}</Badge></TD>
                    <TD>
                      <div className="flex justify-end gap-0.5">
                        <Button variant="ghost" size="icon-sm" title="Edit" onClick={() => setEditing({ id: a.id, mode: a.targetPrice !== null ? 'target' : 'percent', value: a.targetPrice ?? a.percentageDrop ?? 0 })}><Pencil /></Button>
                        <Button variant="ghost" size="icon-sm" title={a.active ? 'Pause' : 'Resume'} onClick={() => patch(a.id, { active: !a.active }, a.active ? 'Alert paused.' : 'Alert resumed.')}>{a.active ? <Pause /> : <Play />}</Button>
                        <Button variant="ghost" size="icon-sm" title="Delete" className="hover:text-red-600" onClick={() => remove(a.id)}><Trash2 /></Button>
                      </div>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Card>

        <Card className="self-start overflow-hidden">
          <CardHeader className="flex-row items-start justify-between pb-4">
            <div>
              <CardTitle>Notifications</CardTitle>
              <CardDescription>{unreadCount} unread</CardDescription>
            </div>
            <Button variant="ghost" size="xs" onClick={readAll} disabled={unreadCount === 0}><Check /> Mark all read</Button>
          </CardHeader>
          {notifications.length === 0 ? (
            <EmptyState icon={Bell} title="No notifications" className="border-t border-border" />
          ) : (
            <ul className="max-h-[560px] divide-y divide-border overflow-y-auto border-t border-border">
              {notifications.map((n) => (
                <li key={n.id} className={cn('flex gap-3 px-5 py-3.5', n.read && 'opacity-60')}>
                  <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', n.read ? 'bg-transparent' : 'bg-zinc-900')} />
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium">{n.title}</div>
                    <p className="mt-0.5 text-[13px] text-zinc-600">{n.body}</p>
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                      {new Date(n.createdAt).toLocaleString()}
                      {n.emailed && <span className="inline-flex items-center gap-1"><Mail className="size-3" /> emailed</span>}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
