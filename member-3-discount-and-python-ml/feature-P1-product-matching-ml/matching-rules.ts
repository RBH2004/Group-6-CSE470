/**
 * P1 – cross-catalog product matching (pure functions, no database).
 *
 * The same algorithm runs in the Python ML service (python-service/matching.py).
 * This TypeScript copy is the documented fallback used when Python is offline,
 * and both are checked against the same labelled pairs so they agree.
 *
 *   1. Exact GTIN (barcode) match            -> linked automatically, score 1.0
 *   2. Otherwise a text similarity 0..1:
 *        score = 0.5 * title   (cosine of character trigrams, brand words removed)
 *              + 0.2 * brand   (1 same brand, 0 different / unknown)
 *              + 0.3 * specs   (Jaccard of size/model tokens such as "128gb", "5kg", "a15")
 *      If both sides name a model code (letters + digits, e.g. "a15" vs "a25") and none
 *      of them agree, the score is multiplied by 0.7: different models are different products.
 *   3. score >= 0.85 auto-match, 0.60–0.85 moderator review, < 0.60 new product.
 */
import { businessRules } from './rules.config.js';

export type MatchDecision = 'auto' | 'review' | 'new';

export interface MatchSide {
  title: string;
  brand?: string | null;
}

export interface SimilarityBreakdown {
  score: number;
  title: number;
  brand: number;
  specs: number;
  modelConflict: boolean;
}

const UNIT_SYNONYMS: Record<string, string> = {
  gb: 'gb', tb: 'tb', kg: 'kg', g: 'g', gm: 'g', gram: 'g', grams: 'g', ml: 'ml', l: 'l', ltr: 'l', litre: 'l', liter: 'l',
  inch: 'inch', in: 'inch', mah: 'mah', w: 'w', pcs: 'pcs', pc: 'pcs', pieces: 'pcs', ton: 'ton', mm: 'mm',
};
const UNIT_TOKEN = /^\d+(\.\d+)?(gb|tb|kg|g|ml|l|inch|mah|w|pcs|ton|mm)$/;
const STOPWORDS = new Set(['the', 'with', 'and', 'for', 'new', 'original', 'official', 'edition', 'bd', 'bangladesh', 'genuine', 'standard']);

/** Lower-case words; "8 GB" -> "8gb", 55" -> 55inch, "1 Litre" -> "1l". */
export function tokenize(text: string): string[] {
  const prepared = text
    .toLowerCase()
    .replace(/"/g, ' inch ')
    .replace(/&/g, ' and ')
    .replace(/(\d+(?:\.\d+)?)\s*(gb|tb|kg|gm|grams|gram|g|ml|ltr|litre|liter|l|inch|in|mah|w|pcs|pc|pieces|ton|mm)\b/g, (_m, n: string, u: string) => ` ${n}${UNIT_SYNONYMS[u]} `);
  return (prepared.match(/[a-z0-9]+(?:\.[0-9]+)?/g) ?? []).filter((t) => !STOPWORDS.has(t));
}

function brandTokens(brand?: string | null): Set<string> {
  return new Set(brand ? tokenize(brand) : []);
}

function trigrams(tokens: string[]): Map<string, number> {
  const text = ` ${tokens.join(' ')} `;
  const grams = new Map<string, number>();
  for (let i = 0; i + 3 <= text.length; i += 1) {
    const gram = text.slice(i, i + 3);
    grams.set(gram, (grams.get(gram) ?? 0) + 1);
  }
  return grams;
}

/** Cosine similarity of two term-count vectors. */
export function cosine(a: Map<string, number>, b: Map<string, number>): number {
  let dot = 0;
  for (const [key, value] of a) dot += value * (b.get(key) ?? 0);
  const norm = (m: Map<string, number>) => Math.sqrt([...m.values()].reduce((s, v) => s + v * v, 0));
  const denominator = norm(a) * norm(b);
  return denominator === 0 ? 0 : dot / denominator;
}

function jaccard(a: Set<string>, b: Set<string>): number {
  const union = new Set([...a, ...b]);
  if (union.size === 0) return 1;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return inter / union.size;
}

const isCode = (t: string) => /\d/.test(t);
const isModelCode = (t: string) => /[a-z]/.test(t) && /\d/.test(t) && !UNIT_TOKEN.test(t);

function brandScore(left: MatchSide, right: MatchSide, leftTokens: string[], rightTokens: string[]): number {
  const lb = brandTokens(left.brand);
  const rb = brandTokens(right.brand);
  const overlaps = (brand: Set<string>, tokens: string[]) => brand.size > 0 && [...brand].every((t) => tokens.includes(t));
  if (lb.size && rb.size) return jaccard(lb, rb) > 0 ? 1 : 0;
  if (rb.size) return overlaps(rb, leftTokens) ? 1 : 0;
  if (lb.size) return overlaps(lb, rightTokens) ? 1 : 0;
  return 0;
}

export function similarity(left: MatchSide, right: MatchSide): SimilarityBreakdown {
  const leftAll = tokenize(left.title);
  const rightAll = tokenize(right.title);
  const brandWords = new Set([...brandTokens(left.brand), ...brandTokens(right.brand)]);
  const leftWords = leftAll.filter((t) => !brandWords.has(t));
  const rightWords = rightAll.filter((t) => !brandWords.has(t));

  const title = cosine(trigrams(leftWords), trigrams(rightWords));
  const brand = brandScore(left, right, leftAll, rightAll);

  const leftCodes = new Set(leftWords.filter(isCode));
  const rightCodes = new Set(rightWords.filter(isCode));
  const specs = leftCodes.size === 0 && rightCodes.size === 0 ? 1 : leftCodes.size === 0 || rightCodes.size === 0 ? 0.5 : jaccard(leftCodes, rightCodes);

  const leftModels = new Set(leftWords.filter(isModelCode));
  const rightModels = new Set(rightWords.filter(isModelCode));
  const modelConflict = leftModels.size > 0 && rightModels.size > 0 && [...leftModels].every((m) => !rightModels.has(m));

  let score = 0.5 * title + 0.2 * brand + 0.3 * specs;
  if (modelConflict) score *= 0.7;
  const r = (x: number) => Math.round(x * 1000) / 1000;
  return { score: r(score), title: r(title), brand, specs: r(specs), modelConflict };
}

export function decideMatch(score: number, gtinMatched = false): MatchDecision {
  if (gtinMatched || score >= businessRules.matchAutoThreshold) return 'auto';
  if (score >= businessRules.matchReviewThreshold) return 'review';
  return 'new';
}

/** A valid GTIN-8/12/13/14: digits only and a correct mod-10 check digit. */
export function isValidGtin(gtin: string | null | undefined): boolean {
  if (!gtin || !/^\d{8}$|^\d{12,14}$/.test(gtin)) return false;
  const digits = gtin.split('').map(Number);
  const check = digits.pop()!;
  const sum = digits.reverse().reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

export interface CatalogEntry {
  variantId: number;
  productId: number;
  title: string; // product name + variant label
  brand: string;
  gtin: string | null;
}

export interface BestMatch {
  entry: CatalogEntry | null;
  method: 'gtin' | 'text' | 'none';
  breakdown: SimilarityBreakdown | null;
  decision: MatchDecision;
}

/** Finds the best catalog entry for an incoming listing: GTIN first, then text similarity. */
export function findBestMatch(incoming: MatchSide & { gtin?: string | null }, catalog: CatalogEntry[]): BestMatch {
  if (incoming.gtin && isValidGtin(incoming.gtin)) {
    const exact = catalog.find((c) => c.gtin === incoming.gtin);
    if (exact) return { entry: exact, method: 'gtin', breakdown: { score: 1, title: 1, brand: 1, specs: 1, modelConflict: false }, decision: 'auto' };
  }
  let best: { entry: CatalogEntry; breakdown: SimilarityBreakdown } | null = null;
  for (const entry of catalog) {
    const breakdown = similarity(incoming, { title: entry.title, brand: entry.brand });
    if (!best || breakdown.score > best.breakdown.score) best = { entry, breakdown };
  }
  if (!best) return { entry: null, method: 'none', breakdown: null, decision: 'new' };
  const decision = decideMatch(best.breakdown.score);
  return { entry: decision === 'new' ? null : best.entry, method: decision === 'new' ? 'none' : 'text', breakdown: best.breakdown, decision };
}

/** Precision/recall of the auto-match rule on labelled pairs (only "auto" counts as a predicted match). */
export function evaluatePairs(pairs: Array<{ left: MatchSide; right: MatchSide; isMatch: boolean }>) {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let review = 0;
  for (const pair of pairs) {
    const decision = decideMatch(similarity(pair.left, pair.right).score);
    if (decision === 'review') review += 1;
    if (decision === 'auto' && pair.isMatch) tp += 1;
    else if (decision === 'auto' && !pair.isMatch) fp += 1;
    else if (decision !== 'auto' && pair.isMatch) fn += 1;
  }
  const precision = tp + fp === 0 ? null : Math.round((tp / (tp + fp)) * 1000) / 1000;
  const recall = tp + fn === 0 ? null : Math.round((tp / (tp + fn)) * 1000) / 1000;
  return { pairs: pairs.length, truePositives: tp, falsePositives: fp, falseNegatives: fn, sentToReview: review, precision, recall };
}
