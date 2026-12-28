"""P3 - suspicious price detection.

Two detectors for one new price against the variant's last 30 days of VERIFIED prices:
  * z-score: z = (x - mean) / std; |z| > 3 is an outlier (needs >= 5 points).
  * isolation forest (Liu, Ting & Zhou, 2008), written with the standard library only:
    100 random trees isolate points by random splits; points that are isolated after few
    splits are anomalies. score = 2 ** (-E[h(x)] / c(n)); score > 0.7 is an outlier.
The NestJS fallback (src/common/anomaly-rules.ts) uses the z-score only.
"""
import math
import random

Z_THRESHOLD = 3.0
ISOLATION_THRESHOLD = 0.7
MIN_POINTS = 5
N_TREES = 100


def z_score(price, history):
    n = len(history)
    if n < MIN_POINTS:
        return None
    mean = sum(history) / n
    variance = sum((p - mean) ** 2 for p in history) / n
    std = max(math.sqrt(variance), mean * 0.01)
    return round((price - mean) / std, 2), round(mean, 2), round(std, 2)


def _c(n):
    """Average path length of an unsuccessful search in a binary search tree of n points."""
    if n <= 1:
        return 0.0
    if n == 2:
        return 1.0
    return 2.0 * (math.log(n - 1) + 0.5772156649) - 2.0 * (n - 1) / n


def _path_length(x, sample, rng, depth, limit):
    if depth >= limit or len(sample) <= 1:
        return depth + _c(len(sample))
    lo, hi = min(sample), max(sample)
    if lo == hi:
        return depth + _c(len(sample))
    split = rng.uniform(lo, hi)
    side = [v for v in sample if v < split] if x < split else [v for v in sample if v >= split]
    return _path_length(x, side, rng, depth + 1, limit)


def isolation_score(price, history, trees=N_TREES, seed=470):
    if len(history) < MIN_POINTS:
        return None
    rng = random.Random(seed)
    size = min(256, len(history))
    limit = math.ceil(math.log2(size)) if size > 1 else 1
    total = 0.0
    for _ in range(trees):
        sample = rng.sample(history, size) + [price]
        total += _path_length(price, sample, rng, 0, limit)
    return round(2 ** (-(total / trees) / _c(size + 1)), 3)


def check_price(price, history):
    z = z_score(price, history)
    if z is None:
        return {'enoughData': False, 'points': len(history), 'outlier': False,
                'reason': 'Fewer than %d verified prices in the last 30 days.' % MIN_POINTS}
    iso = isolation_score(price, history)
    z_value, mean, std = z
    z_flag = abs(z_value) > Z_THRESHOLD
    iso_flag = iso is not None and iso > ISOLATION_THRESHOLD
    return {
        'enoughData': True,
        'points': len(history),
        'z': z_value,
        'mean': mean,
        'stdDev': std,
        'isolationScore': iso,
        'outlier': z_flag or iso_flag,
        'method': 'z-score' if z_flag else ('isolation-forest' if iso_flag else None),
    }
