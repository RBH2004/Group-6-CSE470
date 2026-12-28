/**
 * B7 – before / during / after windows for a promotion's performance report. Pure.
 * "Before" and "after" have the same length as the promotion itself, so the three
 * windows compare like with like.
 */
export interface Window {
  from: Date;
  to: Date;
}

export function promotionWindows(startsAt: Date, endsAt: Date): { before: Window; during: Window; after: Window; lengthDays: number } {
  const length = endsAt.getTime() - startsAt.getTime();
  return {
    before: { from: new Date(startsAt.getTime() - length), to: startsAt },
    during: { from: startsAt, to: endsAt },
    after: { from: endsAt, to: new Date(endsAt.getTime() + length) },
    lengthDays: Math.round((length / 86_400_000) * 10) / 10,
  };
}

/** [from, to) membership; the "during" window includes its end moment. */
export function inWindow(date: Date, w: Window, inclusiveEnd = false): boolean {
  const t = date.getTime();
  return t >= w.from.getTime() && (inclusiveEnd ? t <= w.to.getTime() : t < w.to.getTime());
}

/** % change from `base` to `value`, one decimal. null when there is no base to compare with. */
export function percentChange(base: number | null, value: number | null): number | null {
  if (base === null || value === null || base === 0) return null;
  return Math.round(((value - base) / base) * 1000) / 10;
}
