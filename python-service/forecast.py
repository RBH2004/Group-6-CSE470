"""P5 - 14-day price direction forecast.

Holt's linear exponential smoothing (alpha 0.3, beta 0.1) on the daily median of verified
prices, the same model as src/common/forecast.ts (the NestJS fallback).
Only variants with 30+ observations are forecast. Accuracy: the last 14 days are held out
and MAPE is reported on them.
"""
import datetime as dt

ALPHA = 0.3
BETA = 0.1
MIN_OBSERVATIONS = 30
HORIZON = 14
STABLE_BAND_PCT = 2.0


def daily_series(points):
    """points: [{'date': 'YYYY-MM-DD...', 'price': n}] -> [(day, median)] with gaps carried forward."""
    by_day = {}
    for p in points:
        by_day.setdefault(str(p['date'])[:10], []).append(float(p['price']))
    if not by_day:
        return []
    days = sorted(by_day)

    def median(xs):
        s = sorted(xs)
        m = len(s) // 2
        return s[m] if len(s) % 2 else (s[m - 1] + s[m]) / 2

    out = []
    cursor = dt.date.fromisoformat(days[0])
    end = dt.date.fromisoformat(days[-1])
    last = median(by_day[days[0]])
    while cursor <= end:
        key = cursor.isoformat()
        if key in by_day:
            last = median(by_day[key])
        out.append((key, last))
        cursor += dt.timedelta(days=1)
    return out


def holt_fit(values, alpha=ALPHA, beta=BETA):
    level = values[0]
    trend = values[1] - values[0] if len(values) > 1 else 0.0
    for v in values[1:]:
        previous = level
        level = alpha * v + (1 - alpha) * (level + trend)
        trend = beta * (level - previous) + (1 - beta) * trend
    return level, trend


def holt_forecast(values, horizon):
    level, trend = holt_fit(values)
    return [level + (h + 1) * trend for h in range(horizon)]


def mape(actual, predicted):
    n = min(len(actual), len(predicted))
    if n == 0:
        return 0.0
    return round(sum(abs((a - p) / a) for a, p in zip(actual[:n], predicted[:n])) / n * 100, 2)


def direction(change_pct):
    if change_pct > STABLE_BAND_PCT:
        return 'likely_to_rise'
    if change_pct < -STABLE_BAND_PCT:
        return 'likely_to_drop'
    return 'stable'


def forecast(points, horizon=HORIZON):
    count = len(points)
    if count < MIN_OBSERVATIONS:
        return {'eligible': False, 'observations': count,
                'reason': 'Needs at least %d verified observations (has %d).' % (MIN_OBSERVATIONS, count)}
    daily = daily_series(points)
    series = [p for _, p in daily]
    predicted = holt_forecast(series, horizon)
    backtest = None
    if len(series) > horizon * 2:
        backtest = mape(series[-horizon:], holt_forecast(series[:-horizon], horizon))
    current = series[-1]
    target = predicted[-1]
    change = round((target - current) / current * 100, 1)
    start = dt.date.fromisoformat(daily[-1][0])
    return {
        'eligible': True,
        'observations': count,
        'model': 'holt-linear',
        'direction': direction(change),
        'currentPrice': round(current),
        'predictedPrice': round(target),
        'expectedChangePct': change,
        'mape': backtest,
        'horizonDays': horizon,
        'points': [{'day': (start + dt.timedelta(days=i + 1)).isoformat(), 'price': round(v)} for i, v in enumerate(predicted)],
    }
