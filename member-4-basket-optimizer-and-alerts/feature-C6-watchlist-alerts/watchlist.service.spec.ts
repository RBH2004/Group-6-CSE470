import { describe, expect, it } from 'vitest';
import { WatchlistService, type AlertRuleInput } from './watchlist.service.js';

const armed = (overrides: Partial<AlertRuleInput> = {}): AlertRuleInput => ({
  targetPrice: 950,
  percentageDrop: null,
  baselinePrice: null,
  triggered: false,
  active: true,
  ...overrides,
});

describe('WatchlistService (C6)', () => {
  const service = new WatchlistService();

  it('SRS test: ignores an unverified 890, fires once on a verified 920, re-arms above 950', () => {
    // The unverified 890 never reaches the rule: the service passes only verified prices (null = none).
    expect(service.decide(armed(), null)).toBe('none');

    const fired = service.checkPrice(armed(), 920);
    expect(fired.triggered).toBe(true);
    expect(fired.lastTriggeredAt).toBeInstanceOf(Date);

    expect(service.decide(fired, 900)).toBe('none'); // still below: no second alert
    expect(service.decide(fired, 950)).toBe('none'); // at the target: still not re-armed

    const rearmed = service.checkPrice(fired, 951);
    expect(rearmed.triggered).toBe(false);
    expect(service.decide(rearmed, 940)).toBe('fire'); // the next drop alerts again
  });

  it('percentage alerts use the baseline price (bug fix: no more targetPrice! on undefined)', () => {
    const alert = armed({ targetPrice: null, percentageDrop: 10, baselinePrice: 1000 });
    expect(service.threshold(alert)).toBe(900);
    expect(service.decide(alert, 901)).toBe('none');
    expect(service.decide(alert, 900)).toBe('fire');
  });

  it('a paused alert never fires', () => {
    expect(service.decide(armed({ active: false }), 100)).toBe('none');
  });

  it('a percentage alert without a baseline has no threshold', () => {
    expect(service.threshold(armed({ targetPrice: null, percentageDrop: 10 }))).toBeNull();
  });
});
