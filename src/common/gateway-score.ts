/**
 * B6 – gateway product score (pure, no database).
 *
 * For every product P:
 *   first-purchase share = customers whose FIRST order was P / all customers
 *   90-day repeat rate   = of P's first-time buyers, the share who bought again within 90 days
 *   follow-on spend      = average amount those returning buyers spent in the 90 days after
 *   gateway score        = share × repeat rate × (follow-on spend / highest follow-on spend of any product)
 * Upgrade paths: the next DIFFERENT product P's first-time buyers went on to buy.
 */
import { businessRules } from './rules.config.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface OrderLine {
  customer: string; // hashed id
  productId: number;
  date: Date;
  amount: number;
}

export interface GatewayRow {
  productId: number;
  firstBuyers: number;
  firstPurchaseShare: number;
  repeatRate: number;
  avgFollowOnSpend: number;
  normalizedFollowOn: number;
  score: number;
  paths: Array<{ toProductId: number; customers: number }>;
}

const r4 = (n: number) => Math.round(n * 10000) / 10000;

export function computeGatewayScores(lines: OrderLine[], repeatWindowDays: number = businessRules.gatewayRepeatWindowDays): GatewayRow[] {
  // Group each customer's orders, oldest first (stable for same-day orders: file order).
  const byCustomer = new Map<string, OrderLine[]>();
  lines.forEach((line) => byCustomer.set(line.customer, [...(byCustomer.get(line.customer) ?? []), line]));
  const totalCustomers = byCustomer.size;
  if (totalCustomers === 0) return [];

  type Acc = { firstBuyers: number; repeaters: number; followOnTotal: number; paths: Map<number, number> };
  const acc = new Map<number, Acc>();
  for (const orders of byCustomer.values()) {
    const sorted = orders.map((o, i) => ({ o, i })).sort((a, b) => a.o.date.getTime() - b.o.date.getTime() || a.i - b.i).map((x) => x.o);
    const first = sorted[0];
    const limit = first.date.getTime() + repeatWindowDays * DAY_MS;
    const followOns = sorted.slice(1).filter((o) => o.date.getTime() <= limit);
    const entry = acc.get(first.productId) ?? { firstBuyers: 0, repeaters: 0, followOnTotal: 0, paths: new Map() };
    entry.firstBuyers += 1;
    if (followOns.length > 0) {
      entry.repeaters += 1;
      entry.followOnTotal += followOns.reduce((s, o) => s + o.amount, 0);
    }
    const next = sorted.slice(1).find((o) => o.productId !== first.productId);
    if (next) entry.paths.set(next.productId, (entry.paths.get(next.productId) ?? 0) + 1);
    acc.set(first.productId, entry);
  }

  const rows = [...acc.entries()].map(([productId, a]) => ({
    productId,
    firstBuyers: a.firstBuyers,
    firstPurchaseShare: a.firstBuyers / totalCustomers,
    repeatRate: a.repeaters / a.firstBuyers,
    avgFollowOnSpend: a.repeaters ? a.followOnTotal / a.repeaters : 0,
    paths: [...a.paths.entries()].map(([toProductId, customers]) => ({ toProductId, customers })).sort((x, y) => y.customers - x.customers).slice(0, 3),
  }));
  const maxFollowOn = Math.max(...rows.map((r) => r.avgFollowOnSpend), 0);

  return rows
    .map((r) => {
      const normalizedFollowOn = maxFollowOn > 0 ? r.avgFollowOnSpend / maxFollowOn : 0;
      return {
        ...r,
        firstPurchaseShare: r4(r.firstPurchaseShare),
        repeatRate: r4(r.repeatRate),
        avgFollowOnSpend: Math.round(r.avgFollowOnSpend * 100) / 100,
        normalizedFollowOn: r4(normalizedFollowOn),
        score: r4(r.firstPurchaseShare * r.repeatRate * normalizedFollowOn),
      };
    })
    .sort((a, b) => b.score - a.score || b.firstBuyers - a.firstBuyers);
}

/** A customer id in an upload must already be a SHA-256 hash (64 hex characters). */
export const isSha256Hex = (value: string) => /^[a-f0-9]{64}$/i.test(value.trim());
