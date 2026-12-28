import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { taka } from '../api';

export interface ChartPoint {
  date: string;
  price: number;
  store: string;
  channel: string;
}

/** Fixed channel → colour mapping (colour follows the channel, never its rank). Validated categorical slots 1–3. */
const CHANNEL_COLORS: Record<string, string> = {
  'online marketplace': 'var(--color-series-1)',
  'brand website': 'var(--color-series-2)',
  'physical shop': 'var(--color-series-3)',
};
const colorFor = (channel: string) => CHANNEL_COLORS[channel.toLowerCase()] ?? '#71717a';

const dateLabel = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const compactTaka = (v: number) => (v >= 10000 ? `৳${Math.round(v / 1000)}k` : `৳${Math.round(v).toLocaleString('en-BD')}`);

/**
 * Verified prices over time, one line per channel.
 * Dashed reference lines show the P25 / P75 used by the buy-timing badge.
 */
export function PriceChart({ points, p25, p75 }: { points: ChartPoint[]; p25?: number | null; p75?: number | null }) {
  if (points.length === 0) return <p className="py-10 text-center text-sm text-muted-foreground">No verified prices in this window.</p>;

  const channels = [...new Set(points.map((p) => p.channel))];
  const series = channels.map((channel) => ({
    channel,
    data: points
      .filter((p) => p.channel === channel)
      .map((p) => ({ t: new Date(p.date).getTime(), price: p.price, store: p.store, channel }))
      .sort((a, b) => a.t - b.t),
  }));
  const all = [...points.map((p) => p.price), ...(p25 ? [p25] : []), ...(p75 ? [p75] : [])];
  const [lo, hi] = [Math.min(...all), Math.max(...all)];
  const pad = (hi - lo) * 0.12 || hi * 0.05 || 1;

  return (
    <div>
      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart margin={{ top: 8, right: 44, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="#f0f0f1" vertical={false} />
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={['dataMin', 'dataMax']}
              tickFormatter={dateLabel}
              tick={{ fontSize: 11, fill: '#71717a' }}
              tickLine={false}
              axisLine={{ stroke: '#e4e4e7' }}
              minTickGap={40}
              allowDuplicatedCategory={false}
            />
            <YAxis
              domain={[Math.max(0, lo - pad), hi + pad]}
              tickFormatter={compactTaka}
              tick={{ fontSize: 11, fill: '#71717a' }}
              tickLine={false}
              axisLine={false}
              width={56}
              tickCount={5}
            />
            <Tooltip
              cursor={{ stroke: '#a1a1aa', strokeDasharray: '3 3' }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const p = payload[0].payload as { t: number; price: number; store: string; channel: string };
                return (
                  <div className="rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-lg">
                    <div className="mb-1 text-muted-foreground">{new Date(p.t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</div>
                    <div className="flex items-center gap-2">
                      <span className="size-2 rounded-full" style={{ background: colorFor(p.channel) }} />
                      <span className="tabular font-semibold">{taka(p.price)}</span>
                    </div>
                    <div className="mt-0.5 text-muted-foreground">{p.store} · {p.channel}</div>
                  </div>
                );
              }}
            />
            {p25 ? <ReferenceLine y={p25} stroke="#a1a1aa" strokeDasharray="4 4" label={{ value: 'P25', position: 'right', fontSize: 10, fill: '#71717a' }} /> : null}
            {p75 ? <ReferenceLine y={p75} stroke="#a1a1aa" strokeDasharray="4 4" label={{ value: 'P75', position: 'right', fontSize: 10, fill: '#71717a' }} /> : null}
            {series.map((s) => (
              <Line
                key={s.channel}
                data={s.data}
                dataKey="price"
                name={s.channel}
                type="linear"
                stroke={colorFor(s.channel)}
                strokeWidth={2}
                dot={{ r: 2.5, strokeWidth: 0, fill: colorFor(s.channel) }}
                activeDot={{ r: 5, strokeWidth: 2, stroke: '#fff' }}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-600">
        {channels.map((c) => (
          <span key={c} className="inline-flex items-center gap-1.5 capitalize">
            <span className="h-0.5 w-3 rounded-full" style={{ background: colorFor(c) }} /> {c}
          </span>
        ))}
        {p25 ? <span className="tabular text-muted-foreground">P25 {taka(p25)}</span> : null}
        {p75 ? <span className="tabular text-muted-foreground">P75 {taka(p75)}</span> : null}
      </div>
    </div>
  );
}
