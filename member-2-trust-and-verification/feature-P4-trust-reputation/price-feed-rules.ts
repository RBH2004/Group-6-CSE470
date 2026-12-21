/**
 * B2 – validation of one row of a brand's official price feed CSV.
 * Columns: sku, channel, store (optional for "brand website"), price.
 * Pure: the service passes in lookups built from the database.
 */
export interface FeedLookups {
  /** The brand's own SKUs (upper-cased) -> variant id. */
  skus: Map<string, number>;
  /** Known channel names (lower-cased). */
  channels: Set<string>;
  /** Store name (lower-cased) -> its id and channel name. */
  stores: Map<string, { id: number; channel: string }>;
  /** The brand's own website store, used when the store column is empty for "brand website". */
  brandStoreId: number | null;
}

export interface FeedRowOk {
  ok: true;
  variantId: number;
  storeId: number;
  price: number;
  sku: string;
}
export interface FeedRowError {
  ok: false;
  reason: string;
}

export const REQUIRED_FEED_COLUMNS = ['sku', 'channel', 'price'];

export function validateFeedRow(values: Record<string, string>, lookups: FeedLookups): FeedRowOk | FeedRowError {
  const sku = (values.sku ?? '').trim().toUpperCase();
  if (!sku) return { ok: false, reason: 'Missing SKU' };
  const variantId = lookups.skus.get(sku);
  if (variantId === undefined) return { ok: false, reason: `Unknown SKU "${sku}" (not in your catalog)` };

  const channel = (values.channel ?? '').trim().toLowerCase();
  if (!channel) return { ok: false, reason: 'Missing channel' };
  if (!lookups.channels.has(channel)) return { ok: false, reason: `Unknown channel "${values.channel}"` };

  const rawPrice = (values.price ?? '').replace(/[,৳\s]/g, '');
  if (rawPrice === '') return { ok: false, reason: 'Missing price' };
  const price = Number(rawPrice);
  if (!Number.isFinite(price)) return { ok: false, reason: `Price "${values.price}" is not a number` };
  if (price < 0) return { ok: false, reason: 'Negative price' };
  if (price === 0) return { ok: false, reason: 'Price must be greater than 0' };

  const storeName = (values.store ?? '').trim().toLowerCase();
  let storeId: number;
  if (!storeName) {
    if (channel !== 'brand website' || lookups.brandStoreId === null) return { ok: false, reason: 'Missing store (only brand-website rows may leave it empty)' };
    storeId = lookups.brandStoreId;
  } else {
    const store = lookups.stores.get(storeName);
    if (!store) return { ok: false, reason: `Unknown store "${values.store}"` };
    if (store.channel !== channel) return { ok: false, reason: `Store "${values.store}" is a ${store.channel}, not a ${channel}` };
    storeId = store.id;
  }
  return { ok: true, variantId, storeId, price: Math.round(price * 100) / 100, sku };
}
