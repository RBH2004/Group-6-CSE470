/**
 * B4 – minimum advertised price (MAP) and MSRP rule. Pure.
 * A verified price below the MAP or above the MSRP is a violation.
 */
export type ViolationKind = 'below_map' | 'above_msrp';

export interface MapRuleLike {
  minAdvertisedPrice: number | null;
  msrp: number | null;
}

export function checkMapRule(price: number, rule: MapRuleLike): ViolationKind | null {
  if (rule.minAdvertisedPrice !== null && price < rule.minAdvertisedPrice) return 'below_map';
  if (rule.msrp !== null && price > rule.msrp) return 'above_msrp';
  return null;
}

/** A rule is valid when at least one limit is set and MAP is not above MSRP. */
export function validateMapRule(rule: MapRuleLike): string | null {
  if (rule.minAdvertisedPrice === null && rule.msrp === null) return 'Set a minimum advertised price, an MSRP, or both.';
  if (rule.minAdvertisedPrice !== null && rule.msrp !== null && rule.minAdvertisedPrice > rule.msrp) return 'The minimum advertised price cannot be above the MSRP.';
  return null;
}

export type ViolationState = 'New' | 'Acknowledged' | 'Resolved';

/** New -> Acknowledged -> Resolved, or New -> Resolved. Resolved is final. */
export function canMoveViolation(from: ViolationState, to: ViolationState): boolean {
  if (from === 'Resolved' || from === to) return false;
  if (from === 'New') return to === 'Acknowledged' || to === 'Resolved';
  return to === 'Resolved';
}

export function violationGapPercent(price: number, threshold: number): number {
  return Math.round(((price - threshold) / threshold) * 1000) / 10;
}
