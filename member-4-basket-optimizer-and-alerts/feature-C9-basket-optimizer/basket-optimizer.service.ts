import { Injectable } from '@nestjs/common';

export interface BasketOffer {
  store: string;
  price: number;
  /** Delivery fee of the store. Charged ONCE per store in an order, not once per item. */
  deliveryFee: number;
  verified: boolean;
}

export interface BasketItem {
  id: string;
  name: string;
  quantity: number;
  offers: BasketOffer[];
}

export interface PlanLine {
  itemId: string;
  itemName: string;
  store: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface BasketPlan {
  stores: string[];
  lines: PlanLine[];
  itemsTotal: number;
  deliveryTotal: number;
  total: number;
}

/** Above this many candidate stores the exact search is replaced by a greedy one. */
const MAX_EXACT_STORES = 16;

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * C9 – smart basket optimizer (SRS R9). Pure logic, no database.
 *  - Only verified prices are used; items without any verified price are flagged and left out.
 *  - Single-store plan: the cheapest store that has a verified price for every remaining item.
 *  - Split plan: the cheapest set of stores, where every store used adds its delivery fee once.
 */
@Injectable()
export class BasketOptimizerService {
  optimize(items: BasketItem[]) {
    const verifiedItems = items.map((item) => ({ ...item, offers: item.offers.filter((offer) => offer.verified) }));
    const missing = verifiedItems.filter((item) => item.offers.length === 0).map((item) => item.name);
    const priced = verifiedItems.filter((item) => item.offers.length > 0);
    const fees = this.storeFees(priced);

    const cheapestPerItem = priced.map((item) => {
      const best = [...item.offers].sort((a, b) => a.price - b.price)[0];
      return { itemId: item.id, itemName: item.name, store: best.store, unitPrice: best.price, quantity: item.quantity, lineTotal: round2(best.price * item.quantity) };
    });

    const singleStorePlan = this.findSingleStorePlan(priced, fees);
    const splitAcrossStoresPlan = this.findSplitPlan(priced, fees);
    const best =
      singleStorePlan && splitAcrossStoresPlan
        ? splitAcrossStoresPlan.total < singleStorePlan.total
          ? 'split'
          : 'single'
        : splitAcrossStoresPlan
          ? 'split'
          : singleStorePlan
            ? 'single'
            : null;

    return {
      missing,
      cheapestPerItem,
      singleStorePlan,
      splitAcrossStoresPlan,
      recommended: best,
      savings: singleStorePlan && splitAcrossStoresPlan ? round2(Math.max(0, singleStorePlan.total - splitAcrossStoresPlan.total)) : 0,
    };
  }

  /** One delivery fee per store (the highest fee seen for that store, to be safe). */
  private storeFees(items: BasketItem[]): Map<string, number> {
    const fees = new Map<string, number>();
    for (const offer of items.flatMap((item) => item.offers)) {
      fees.set(offer.store, Math.max(fees.get(offer.store) ?? 0, offer.deliveryFee));
    }
    return fees;
  }

  /** Builds the plan that buys every item at the cheapest of the given stores. */
  private planFor(items: BasketItem[], stores: Set<string>, fees: Map<string, number>): BasketPlan | null {
    const lines: PlanLine[] = [];
    for (const item of items) {
      const best = item.offers.filter((offer) => stores.has(offer.store)).sort((a, b) => a.price - b.price)[0];
      if (!best) return null; // this store set cannot supply the item
      lines.push({ itemId: item.id, itemName: item.name, store: best.store, unitPrice: best.price, quantity: item.quantity, lineTotal: round2(best.price * item.quantity) });
    }
    const used = [...new Set(lines.map((line) => line.store))].sort();
    const itemsTotal = round2(lines.reduce((sum, line) => sum + line.lineTotal, 0));
    const deliveryTotal = round2(used.reduce((sum, store) => sum + (fees.get(store) ?? 0), 0));
    return { stores: used, lines, itemsTotal, deliveryTotal, total: round2(itemsTotal + deliveryTotal) };
  }

  private findSingleStorePlan(items: BasketItem[], fees: Map<string, number>): BasketPlan | null {
    if (items.length === 0) return null;
    let best: BasketPlan | null = null;
    for (const store of fees.keys()) {
      const plan = this.planFor(items, new Set([store]), fees);
      if (plan && (!best || plan.total < best.total)) best = plan;
    }
    return best;
  }

  /**
   * Tries every combination of stores (2^n, n ≤ 16) and keeps the cheapest total
   * including one delivery fee per store used. Falls back to "cheapest store per
   * item" when there are too many stores to try them all.
   */
  private findSplitPlan(items: BasketItem[], fees: Map<string, number>): BasketPlan | null {
    if (items.length === 0) return null;
    const stores = [...fees.keys()];
    if (stores.length > MAX_EXACT_STORES) return this.planFor(items, new Set(stores), fees);

    let best: BasketPlan | null = null;
    for (let mask = 1; mask < 1 << stores.length; mask += 1) {
      const subset = new Set(stores.filter((_, index) => mask & (1 << index)));
      const plan = this.planFor(items, subset, fees);
      if (plan && plan.stores.length === subset.size && (!best || plan.total < best.total)) best = plan;
    }
    return best;
  }
}
