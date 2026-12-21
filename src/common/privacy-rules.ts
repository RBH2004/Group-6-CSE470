/**
 * P7 privacy rule used by the brand dashboards (B5, B8):
 * a number is only shown to a brand when it covers 5 or more distinct customers.
 */
import { businessRules } from './rules.config.js';

export interface Suppressible<T> {
  value: T | null;
  suppressed: boolean;
}

export function suppressSmallGroup<T>(value: T, distinctCustomers: number, minimum: number = businessRules.minAggregateCustomers): Suppressible<T> {
  return distinctCustomers >= minimum ? { value, suppressed: false } : { value: null, suppressed: true };
}

/** Counts distinct, non-empty actor keys. */
export function distinctCount(keys: Array<string | number | null | undefined>): number {
  return new Set(keys.filter((k) => k !== null && k !== undefined && k !== '')).size;
}
