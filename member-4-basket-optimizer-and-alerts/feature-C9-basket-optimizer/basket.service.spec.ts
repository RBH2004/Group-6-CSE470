import { describe, expect, it } from 'vitest';
import { BasketOptimizerService, type BasketItem } from './basket.service.js';

// SRS C9 test: 4 items across 3 stores with delivery fees, 1 item without a verified price.
// Store fees: A = 60, B = 0, C = 20 (charged once per store used).
const offer = (store: string, price: number, verified = true) => ({ store, price, deliveryFee: { A: 60, B: 0, C: 20 }[store]!, verified });
const basket: BasketItem[] = [
  { id: 'rice', name: 'Rice', quantity: 2, offers: [offer('A', 100), offer('B', 110), offer('C', 90)] },
  { id: 'oil', name: 'Oil', quantity: 1, offers: [offer('A', 200), offer('B', 190), offer('C', 180)] },
  { id: 'soap', name: 'Soap', quantity: 3, offers: [offer('A', 30), offer('B', 35)] },
  { id: 'tea', name: 'Tea', quantity: 1, offers: [offer('A', 50, false)] },
];

describe('BasketOptimizerService (C9)', () => {
  const service = new BasketOptimizerService();
  const result = service.optimize(basket);

  it('flags the item that has no verified price and leaves it out of the plans', () => {
    expect(result.missing).toEqual(['Tea']);
    expect(result.singleStorePlan!.lines.map((l) => l.itemId)).not.toContain('tea');
  });

  it('finds the cheapest single store (hand calculation: B = 220 + 190 + 105 + 0 = 515)', () => {
    // A = 200 + 200 + 90 + 60 = 550; C cannot sell soap.
    expect(result.singleStorePlan).toMatchObject({ stores: ['B'], itemsTotal: 515, deliveryTotal: 0, total: 515 });
  });

  it('finds the cheapest split plan, charging each store fee once (B + C = 465 + 20 = 485)', () => {
    // rice 2 x 90 at C, oil 180 at C, soap 3 x 35 at B -> 465, plus C's fee once (20).
    expect(result.splitAcrossStoresPlan).toMatchObject({ stores: ['B', 'C'], itemsTotal: 465, deliveryTotal: 20, total: 485 });
    expect(result.recommended).toBe('split');
    expect(result.savings).toBe(30);
  });

  it('charges a store delivery fee once, not once per item', () => {
    const twoItemsOneStore = service.optimize([
      { id: 'x', name: 'X', quantity: 1, offers: [{ store: 'A', price: 100, deliveryFee: 50, verified: true }] },
      { id: 'y', name: 'Y', quantity: 1, offers: [{ store: 'A', price: 100, deliveryFee: 50, verified: true }] },
    ]);
    expect(twoItemsOneStore.singleStorePlan!.total).toBe(250);
    expect(twoItemsOneStore.splitAcrossStoresPlan!.total).toBe(250);
  });

  it('returns no plans when nothing has a verified price', () => {
    const empty = service.optimize([{ id: 't', name: 'Tea', quantity: 1, offers: [offer('A', 50, false)] }]);
    expect(empty.singleStorePlan).toBeNull();
    expect(empty.splitAcrossStoresPlan).toBeNull();
    expect(empty.missing).toEqual(['Tea']);
  });
});
