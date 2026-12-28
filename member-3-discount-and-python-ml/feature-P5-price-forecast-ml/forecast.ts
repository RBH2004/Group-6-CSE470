/**
 * P5 – 14-day price direction forecast (pure functions).
 *
 * Model: Holt's linear exponential smoothing (level + trend) on the DAILY MEDIAN of
 * verified prices for one variant. The Python service (forecast.py) runs the same
 * model; this copy is the fallback when Python is offline.
 *
 *   level_t = a * y_t + (1 - a) * (level_{t-1} + trend_{t-1})
 *   trend_t = b * (level_t - level_{t-1}) + (1 - b) * trend_{t-1}
 *   forecast(t + h) = level_t + h * trend_t
 *
 * Direction: expected change over 14 days > +2 % "likely to rise", < -2 % "likely to drop",
 * otherwise "stable". Accuracy: the last 14 days are held out, the model is fitted on the
 * rest and MAPE (mean absolute percentage error) is measured on the held-out days.
 */
import { businessRules } from './rules.config.js';

export type ForecastDirection = 'likely_to_drop' | 'stable' | 'likely_to_rise';

const DAY_MS = 24 * 60 * 60 * 1000;
export const ALPHA = 0.3;
export const BETA = 0.1;

/** One value per calendar day (median of that day's prices); missing days are carried forward. */
export function dailySeries(points: Array<{ date: Date; price: number }>): Array<{ day: string; price: number }> {
  if (points.length === 0) return [];
  const byDay = new Map<string, number[]>();
  for (const p of points) {
    const day = p.date.toISOString().slice(0, 10);
    byDay.set(day, [...(byDay.get(day) ?? []), p.price]);
  }
  const days = [...byDay.keys()].sort();
  const median = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const out: Array<{ day: string; price: number }> = [];
  let cursor = new Date(`${days[0]}T00:00:00Z`).getTime();
  const end = new Date(`${days[days.length - 1]}T00:00:00Z`).getTime();
  let last = median(byDay.get(days[0])!);
  for (; cursor <= end; cursor += DAY_MS) {
    const day = new Date(cursor).toISOString().slice(0, 10);
    if (byDay.has(day)) last = median(byDay.get(day)!);
    out.push({ day, price: last });
  }
  return out;
}

export function holtFit(values: number[], alpha = ALPHA, beta = BETA): { level: number; trend: number } {
  let level = values[0];
  let trend = values.length > 1 ? values[1] - values[0] : 0;
  for (let i = 1; i < values.length; i += 1) {
    const previous = level;
    level = alpha * values[i] + (1 - alpha) * (level + trend);
    trend = beta * (level - previous) + (1 - beta) * trend;
  }
  return { level, trend };
}

export function holtForecast(values: number[], horizon: number): number[] {
  const { level, trend } = holtFit(values);
  return Array.from({ length: horizon }, (_, h) => level + (h + 1) * trend);
}

export function mape(actual: number[], predicted: number[]): number {
  const n = Math.min(actual.length, predicted.length);
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i += 1) sum += Math.abs((actual[i] - predicted[i]) / actual[i]);
  return Math.round((sum / n) * 10000) / 100; // percent, 2 decimals
}

export function directionOf(changePct: number): ForecastDirection {
  if (changePct > businessRules.forecastStableBandPct) return 'likely_to_rise';
  if (changePct < -businessRules.forecastStableBandPct) return 'likely_to_drop';
  return 'stable';
}

export interface ForecastResult {
  eligible: boolean;
  observations: number;
  reason?: string;
  direction?: ForecastDirection;
  currentPrice?: number;
  predictedPrice?: number;
  expectedChangePct?: number;
  mape?: number | null;
  horizonDays?: number;
  points?: Array<{ day: string; price: number }>;
}

/** Forecast for one variant from its verified observations. */
export function forecastFromObservations(observations: Array<{ date: Date; price: number }>, horizon = businessRules.forecastHorizonDays): ForecastResult {
  const count = observations.length;
  if (count < businessRules.forecastMinObservations) {
    return { eligible: false, observations: count, reason: `Needs at least ${businessRules.forecastMinObservations} verified observations (has ${count}).` };
  }
  const daily = dailySeries(observations);
  const series = daily.map((d) => d.price);
  const lastDay = daily.at(-1)!.day;
  const forecast = holtForecast(series, horizon);

  // Backtest: fit without the last 14 days, predict them, compare.
  const holdout = businessRules.forecastBacktestDays;
  const backtest = series.length > holdout * 2 ? mape(series.slice(-holdout), holtForecast(series.slice(0, -holdout), holdout)) : null;

  const current = series.at(-1)!;
  const predicted = forecast.at(-1)!;
  const changePct = Math.round(((predicted - current) / current) * 1000) / 10;
  const start = new Date(`${lastDay}T00:00:00Z`).getTime();
  return {
    eligible: true,
    observations: count,
    direction: directionOf(changePct),
    currentPrice: Math.round(current),
    predictedPrice: Math.round(predicted),
    expectedChangePct: changePct,
    mape: backtest,
    horizonDays: horizon,
    points: forecast.map((price, i) => ({ day: new Date(start + (i + 1) * DAY_MS).toISOString().slice(0, 10), price: Math.round(price) })),
  };
}
