import { Injectable } from '@nestjs/common';

/** The fields of a watchlist alert that the rule needs (the entity has more). */
export interface AlertRuleInput {
  targetPrice: number | null;
  /** e.g. 10 = alert when the price drops 10 % below `baselinePrice`. */
  percentageDrop: number | null;
  /** Lowest verified price when the alert was created (needed for percentage alerts). */
  baselinePrice: number | null;
  triggered: boolean;
  active: boolean;
}

export type AlertDecision = 'fire' | 'rearm' | 'none';

/**
 * C6 – pure alert rule (SRS R6).
 *  - Only VERIFIED prices are passed in; `null` means "no verified price", so nothing happens.
 *  - Fires once when the price reaches the threshold.
 *  - Re-arms only after the price rises above the threshold again.
 *  - Paused (inactive) alerts never fire.
 */
@Injectable()
export class WatchlistService {
  /**
   * The price an alert is waiting for.
   * Bug fix: the old code multiplied `targetPrice!` for percentage alerts, which is
   * undefined when only a percentage is set. Percentage alerts now use the baseline price.
   */
  threshold(alert: Pick<AlertRuleInput, 'targetPrice' | 'percentageDrop' | 'baselinePrice'>): number | null {
    if (alert.targetPrice !== null && alert.targetPrice !== undefined) return alert.targetPrice;
    if (alert.percentageDrop !== null && alert.percentageDrop !== undefined && alert.baselinePrice) {
      return Math.round(alert.baselinePrice * (1 - alert.percentageDrop / 100) * 100) / 100;
    }
    return null;
  }

  decide(alert: AlertRuleInput, verifiedPrice: number | null): AlertDecision {
    if (!alert.active || verifiedPrice === null) return 'none';
    const threshold = this.threshold(alert);
    if (threshold === null) return 'none';
    if (verifiedPrice <= threshold && !alert.triggered) return 'fire';
    if (verifiedPrice > threshold && alert.triggered) return 'rearm';
    return 'none';
  }

  /** Convenience wrapper that returns the updated alert (used by tests and the cron job). */
  checkPrice<T extends AlertRuleInput>(alert: T, verifiedPrice: number | null): T & { lastTriggeredAt?: Date | null } {
    const decision = this.decide(alert, verifiedPrice);
    if (decision === 'fire') return { ...alert, triggered: true, lastTriggeredAt: new Date() };
    if (decision === 'rearm') return { ...alert, triggered: false };
    return alert;
  }
}
