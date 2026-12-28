/**
 * P2 – online vs in-store reconciliation (pure functions).
 *
 * channel gap (per region) = in-store median in that region − online median.
 * Online stores deliver nationwide, so the online median uses every online listing;
 * the in-store median uses only physical shops in that region.
 * Prices are compared per variant (same pack size), so units always agree.
 */
import { median } from './community-rules.js';

export interface ChannelPoint {
  price: number;
  channelKind: 'online' | 'in_store';
  region: string;
}

export interface RegionGap {
  region: string;
  inStoreMedian: number | null;
  inStorePoints: number;
  onlineMedian: number | null;
  onlinePoints: number;
  gap: number | null; // in-store minus online, in taka
  gapPct: number | null; // relative to online
  cheaper: 'online' | 'in_store' | 'same' | null;
}

export function channelGaps(points: ChannelPoint[]): { onlineMedian: number | null; onlinePoints: number; regions: RegionGap[] } {
  const online = points.filter((p) => p.channelKind === 'online').map((p) => p.price);
  const onlineMedian = median(online);
  const regions = [...new Set(points.filter((p) => p.channelKind === 'in_store').map((p) => p.region))].sort();
  return {
    onlineMedian,
    onlinePoints: online.length,
    regions: regions.map((region) => {
      const shop = points.filter((p) => p.channelKind === 'in_store' && p.region === region).map((p) => p.price);
      const inStoreMedian = median(shop);
      const gap = inStoreMedian !== null && onlineMedian !== null ? Math.round((inStoreMedian - onlineMedian) * 100) / 100 : null;
      const gapPct = gap !== null && onlineMedian ? Math.round((gap / onlineMedian) * 1000) / 10 : null;
      return {
        region,
        inStoreMedian,
        inStorePoints: shop.length,
        onlineMedian,
        onlinePoints: online.length,
        gap,
        gapPct,
        cheaper: gap === null ? null : Math.abs(gapPct ?? 0) < 0.5 ? 'same' : gap > 0 ? 'online' : 'in_store',
      };
    }),
  };
}
