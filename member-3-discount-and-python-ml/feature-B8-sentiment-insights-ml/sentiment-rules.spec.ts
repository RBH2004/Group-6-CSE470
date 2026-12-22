import { describe, expect, it } from 'vitest';
import { ruleBasedSentiment, sentimentCounts } from './sentiment-rules.js';

describe('C8 sentiment fallback rules (used when Python is offline)', () => {
  it('labels clear reviews', () => {
    expect(ruleBasedSentiment('Great value, very happy')).toBe('positive');
    expect(ruleBasedSentiment('Fake discount and overpriced')).toBe('negative');
    expect(ruleBasedSentiment('Arrived on Tuesday')).toBe('neutral');
  });

  it('flips a word after "not"', () => {
    expect(ruleBasedSentiment('not good')).toBe('negative');
    expect(ruleBasedSentiment('not bad')).toBe('positive');
  });

  it('counts labels', () => {
    expect(sentimentCounts(['positive', 'negative', 'positive', null])).toEqual({ positive: 2, neutral: 0, negative: 1 });
  });
});
