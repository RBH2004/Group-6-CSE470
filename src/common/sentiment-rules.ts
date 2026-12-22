/**
 * C8 fallback sentiment (NFR-7): used only when the Python ML service on port 5001
 * is offline. A small keyword list with negation ("not good" counts as negative).
 * The real classifier is the Naive Bayes model in python-service/sentiment.py.
 */
export type Sentiment = 'positive' | 'neutral' | 'negative';

const POSITIVE = ['great', 'good', 'excellent', 'happy', 'love', 'best', 'cheap', 'cheaper', 'reliable', 'worth', 'fresh', 'genuine', 'recommend', 'perfect', 'fair', 'satisfied', 'amazing', 'nice', 'fast', 'original', 'value'];
const NEGATIVE = ['bad', 'poor', 'fake', 'expensive', 'overpriced', 'terrible', 'worst', 'broke', 'broken', 'damaged', 'expired', 'scam', 'misleading', 'late', 'wrong', 'waste', 'disappointed', 'lie', 'refund', 'flimsy', 'stopped'];
const NEGATIONS = ['not', 'no', 'never', "don't", 'dont', "isn't", "wasn't", "didn't"];

export function ruleBasedSentiment(text: string): Sentiment {
  const words = text.toLowerCase().match(/[a-z']+/g) ?? [];
  let score = 0;
  words.forEach((word, index) => {
    const negated = index > 0 && NEGATIONS.includes(words[index - 1]);
    const value = POSITIVE.includes(word) ? 1 : NEGATIVE.includes(word) ? -1 : 0;
    score += negated ? -value : value;
  });
  return score > 0 ? 'positive' : score < 0 ? 'negative' : 'neutral';
}

export function sentimentCounts(labels: Array<Sentiment | null>): Record<Sentiment, number> {
  const counts: Record<Sentiment, number> = { positive: 0, neutral: 0, negative: 0 };
  for (const label of labels) if (label) counts[label] += 1;
  return counts;
}
