import { useEffect, useState } from 'react';
import { Activity, Cpu, RefreshCw } from 'lucide-react';
import { api } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Notice, PageHeader } from '@/components/ui/misc';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { KpiCard } from './brand/shared';

const MODELS = [
  { key: 'sentiment', feature: 'C8 / B8', name: 'Review & concern sentiment', fallback: 'Keyword rules' },
  { key: 'matching', feature: 'P1', name: 'Product matching', fallback: 'Same similarity rules in TypeScript' },
  { key: 'anomaly', feature: 'P3', name: 'Suspicious price detection', fallback: 'z-score only' },
  { key: 'forecast', feature: 'P5', name: '14-day price forecast', fallback: 'Same Holt model in TypeScript' },
];

/**
 * The Python ML service (python-service/app.py, port 5001) and the quality numbers
 * of each model. Every feature keeps working without it (TypeScript fallbacks, NFR-7).
 */
export function DataServicesPage({ pythonOnline, onRefresh }: { pythonOnline: boolean; onRefresh: () => void }) {
  const [health, setHealth] = useState<any>(null);
  const [forecasts, setForecasts] = useState<any>(null);
  const [matching, setMatching] = useState<any>(null);

  const load = async () => {
    onRefresh();
    const [h, f, m] = await Promise.all([api('/api/python/status'), api('/api/forecasts/summary'), api('/api/matching/evaluation')]);
    setHealth(h.ok ? h.data : null);
    setForecasts(f.ok ? f.data : null);
    setMatching(m.ok ? m.data : null);
  };
  useEffect(() => {
    load();
  }, []);

  const ev = matching?.python ?? matching?.typescript;

  return (
    <div className="space-y-6">
      <PageHeader
        title="ML services"
        description="The Python service on port 5001 runs the machine-learning models. When it is offline, each feature falls back to the documented TypeScript rules, so nothing stops working."
        actions={<Button variant="outline" size="sm" onClick={load}><RefreshCw /> Check again</Button>}
      />

      <Card>
        <CardContent className="flex flex-wrap items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl border border-border bg-surface"><Cpu className="size-5 text-muted-foreground" /></div>
          <div className="mr-auto">
            <div className="text-[13px] font-semibold">Python ML service</div>
            <div className="text-xs text-muted-foreground">{health?.runtime ?? 'python-service/app.py'} · port 5001</div>
          </div>
          <Badge tone={pythonOnline ? 'success' : 'warning'}><Activity /> {pythonOnline ? 'Online' : 'Offline – using fallbacks'}</Badge>
        </CardContent>
      </Card>
      {!pythonOnline && <Notice>Start it with <code className="rounded bg-zinc-100 px-1">npm run start:python</code>. Nest checks it with a short timeout on every call.</Notice>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Matching precision (P1)" value={ev ? `${Math.round(ev.precision * 1000) / 10}%` : '—'} hint={ev ? `${ev.pairs} labelled pairs · recall ${Math.round(ev.recall * 1000) / 10}%` : undefined} />
        <KpiCard label="Forecast error (P5)" value={forecasts?.averageMape !== null && forecasts?.averageMape !== undefined ? `${forecasts.averageMape}%` : '—'} hint={forecasts ? `Average MAPE on a ${forecasts.backtestDays}-day backtest · median ${forecasts.medianMape}%` : undefined} />
        <KpiCard label="Forecasts stored" value={forecasts?.variants ?? '—'} hint={forecasts ? `${forecasts.byDirection.likely_to_drop} drop · ${forecasts.byDirection.stable} stable · ${forecasts.byDirection.likely_to_rise} rise` : undefined} />
        <KpiCard label="Forecast engine" value={forecasts?.engine === 'ml' ? 'Python' : forecasts?.engine === 'rules' ? 'TypeScript' : '—'} hint="Refreshed daily at 02:30" />
      </div>

      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle>Models</CardTitle>
          <CardDescription>What runs in Python, and what takes over when the service is offline.</CardDescription>
        </CardHeader>
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Feature</TH>
              <TH>Model</TH>
              <TH>Details</TH>
              <TH>Fallback</TH>
            </TR>
          </THead>
          <TBody className="text-[13px]">
            {MODELS.map((m) => {
              const info = health?.models?.[m.key];
              return (
                <TR key={m.key}>
                  <TD><div className="font-medium">{m.name}</div><div className="text-xs text-muted-foreground">{m.feature}</div></TD>
                  <TD>{info?.model ?? '—'}</TD>
                  <TD className="text-xs text-muted-foreground">
                    {m.key === 'sentiment' && info && `${info.trainingSize} training sentences`}
                    {m.key === 'anomaly' && info && `z > ${info.zThreshold} or isolation score > ${info.isolationThreshold}`}
                    {m.key === 'forecast' && info && `${info.horizonDays}-day horizon, ${info.minObservations}+ observations`}
                    {m.key === 'matching' && info?.evaluation && `precision ${info.evaluation.precision} on ${info.evaluation.pairs} pairs`}
                  </TD>
                  <TD className="text-xs">{m.fallback}</TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      </Card>
    </div>
  );
}
