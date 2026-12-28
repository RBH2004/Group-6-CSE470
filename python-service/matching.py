"""P1 - cross-catalog product matching.

Same algorithm as src/common/matching-rules.ts (the NestJS fallback), so both give the
same score for the same pair:

    score = 0.5 * title  (cosine of character trigrams, brand words removed)
          + 0.2 * brand  (1 same brand, 0 different / unknown)
          + 0.3 * specs  (Jaccard of tokens that contain a digit: "128gb", "5kg", "a15")
    x 0.7 when both sides name model codes (letters + digits) and none agree.

    GTIN exact match -> auto; score >= 0.85 auto; 0.60-0.85 moderator review; < 0.60 new product.
"""
import csv
import math
import os
import re

AUTO_THRESHOLD = 0.85
REVIEW_THRESHOLD = 0.60

UNIT_SYNONYMS = {
    'gb': 'gb', 'tb': 'tb', 'kg': 'kg', 'g': 'g', 'gm': 'g', 'gram': 'g', 'grams': 'g', 'ml': 'ml', 'l': 'l',
    'ltr': 'l', 'litre': 'l', 'liter': 'l', 'inch': 'inch', 'in': 'inch', 'mah': 'mah', 'w': 'w', 'pcs': 'pcs',
    'pc': 'pcs', 'pieces': 'pcs', 'ton': 'ton', 'mm': 'mm',
}
UNIT_RE = re.compile(r'(\d+(?:\.\d+)?)\s*(gb|tb|kg|gm|grams|gram|g|ml|ltr|litre|liter|l|inch|in|mah|w|pcs|pc|pieces|ton|mm)\b')
UNIT_TOKEN = re.compile(r'^\d+(\.\d+)?(gb|tb|kg|g|ml|l|inch|mah|w|pcs|ton|mm)$')
TOKEN_RE = re.compile(r'[a-z0-9]+(?:\.[0-9]+)?')
STOPWORDS = {'the', 'with', 'and', 'for', 'new', 'original', 'official', 'edition', 'bd', 'bangladesh', 'genuine', 'standard'}


def tokenize(text):
    prepared = (text or '').lower().replace('"', ' inch ').replace('&', ' and ')
    prepared = UNIT_RE.sub(lambda m: ' %s%s ' % (m.group(1), UNIT_SYNONYMS[m.group(2)]), prepared)
    return [t for t in TOKEN_RE.findall(prepared) if t not in STOPWORDS]


def _trigrams(tokens):
    text = ' %s ' % ' '.join(tokens)
    grams = {}
    for i in range(0, len(text) - 2):
        g = text[i:i + 3]
        grams[g] = grams.get(g, 0) + 1
    return grams


def cosine(a, b):
    dot = sum(v * b.get(k, 0) for k, v in a.items())
    na = math.sqrt(sum(v * v for v in a.values()))
    nb = math.sqrt(sum(v * v for v in b.values()))
    return 0.0 if na * nb == 0 else dot / (na * nb)


def _jaccard(a, b):
    union = a | b
    if not union:
        return 1.0
    return len(a & b) / len(union)


def _is_code(t):
    return any(c.isdigit() for c in t)


def _is_model(t):
    return any(c.isalpha() for c in t) and any(c.isdigit() for c in t) and not UNIT_TOKEN.match(t)


def _brand_score(left, right, left_tokens, right_tokens):
    lb = set(tokenize(left.get('brand') or ''))
    rb = set(tokenize(right.get('brand') or ''))
    if lb and rb:
        return 1 if lb & rb else 0
    if rb:
        return 1 if all(t in left_tokens for t in rb) else 0
    if lb:
        return 1 if all(t in right_tokens for t in lb) else 0
    return 0


def _round3(x):
    # Same rounding as Math.round(x * 1000) / 1000 in TypeScript (half away from zero for positives).
    return math.floor(x * 1000 + 0.5) / 1000


def similarity(left, right):
    left_all = tokenize(left.get('title', ''))
    right_all = tokenize(right.get('title', ''))
    brand_words = set(tokenize(left.get('brand') or '')) | set(tokenize(right.get('brand') or ''))
    left_words = [t for t in left_all if t not in brand_words]
    right_words = [t for t in right_all if t not in brand_words]

    title = cosine(_trigrams(left_words), _trigrams(right_words))
    brand = _brand_score(left, right, left_all, right_all)

    lc = {t for t in left_words if _is_code(t)}
    rc = {t for t in right_words if _is_code(t)}
    if not lc and not rc:
        specs = 1.0
    elif not lc or not rc:
        specs = 0.5
    else:
        specs = _jaccard(lc, rc)

    lm = {t for t in left_words if _is_model(t)}
    rm = {t for t in right_words if _is_model(t)}
    conflict = bool(lm) and bool(rm) and not (lm & rm)

    score = 0.5 * title + 0.2 * brand + 0.3 * specs
    if conflict:
        score *= 0.7
    return {'score': _round3(score), 'title': _round3(title), 'brand': brand, 'specs': _round3(specs), 'modelConflict': conflict}


def decide(score, gtin_matched=False):
    if gtin_matched or score >= AUTO_THRESHOLD:
        return 'auto'
    if score >= REVIEW_THRESHOLD:
        return 'review'
    return 'new'


def is_valid_gtin(gtin):
    if not gtin or not re.match(r'^(\d{8}|\d{12,14})$', gtin):
        return False
    digits = [int(d) for d in gtin]
    check = digits.pop()
    total = sum(d * (3 if i % 2 == 0 else 1) for i, d in enumerate(reversed(digits)))
    return (10 - total % 10) % 10 == check


def best_match(incoming, catalog):
    """incoming: {title, brand, gtin}; catalog: [{variantId, productId, title, brand, gtin}]."""
    gtin = incoming.get('gtin')
    if gtin and is_valid_gtin(gtin):
        for entry in catalog:
            if entry.get('gtin') == gtin:
                return {'variantId': entry['variantId'], 'method': 'gtin', 'decision': 'auto',
                        'breakdown': {'score': 1, 'title': 1, 'brand': 1, 'specs': 1, 'modelConflict': False}}
    best = None
    for entry in catalog:
        b = similarity(incoming, {'title': entry.get('title', ''), 'brand': entry.get('brand')})
        if best is None or b['score'] > best[1]['score']:
            best = (entry, b)
    if best is None:
        return {'variantId': None, 'method': 'none', 'decision': 'new', 'breakdown': None}
    decision = decide(best[1]['score'])
    return {
        'variantId': None if decision == 'new' else best[0]['variantId'],
        'method': 'none' if decision == 'new' else 'text',
        'decision': decision,
        'breakdown': best[1],
    }


def load_pairs(path=None):
    path = path or os.path.join(os.path.dirname(__file__), 'data', 'match_pairs.csv')
    with open(path, newline='', encoding='utf-8') as fh:
        return [
            ({'title': r['left_title'], 'brand': r['left_brand'] or None},
             {'title': r['right_title'], 'brand': r['right_brand'] or None},
             r['is_match'].strip() == '1')
            for r in csv.DictReader(fh)
        ]


def evaluate(pairs=None):
    """Precision of the auto-match rule on the labelled set (only 'auto' counts as a predicted match)."""
    pairs = pairs if pairs is not None else load_pairs()
    tp = fp = fn = review = 0
    for left, right, is_match in pairs:
        d = decide(similarity(left, right)['score'])
        if d == 'review':
            review += 1
        if d == 'auto' and is_match:
            tp += 1
        elif d == 'auto':
            fp += 1
        elif is_match:
            fn += 1
    precision = None if tp + fp == 0 else round(tp / (tp + fp), 3)
    recall = None if tp + fn == 0 else round(tp / (tp + fn), 3)
    return {'pairs': len(pairs), 'truePositives': tp, 'falsePositives': fp, 'falseNegatives': fn,
            'sentToReview': review, 'precision': precision, 'recall': recall}
