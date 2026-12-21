import { Injectable, Logger } from '@nestjs/common';
import { ruleBasedSentiment, type Sentiment } from '../common/sentiment-rules.js';

export interface SentimentResult {
  label: Sentiment;
  confidence: number | null;
  source: 'ml' | 'rules';
}

/**
 * C8 "MlClient" from the SRS: sends review text to the Python Naive Bayes model
 * (POST /api/sentiment on port 5001). If the service is offline or slow (2 s),
 * it falls back to the keyword rules so reviews never fail (NFR-7).
 */
@Injectable()
export class SentimentClient {
  private readonly logger = new Logger(SentimentClient.name);
  private readonly baseUrl = process.env.PYTHON_SERVICE_URL ?? 'http://127.0.0.1:5001';

  async classify(texts: string[]): Promise<SentimentResult[]> {
    if (texts.length === 0) return [];
    try {
      // The Python service labels at most 200 texts per request.
      const results: SentimentResult[] = [];
      for (let i = 0; i < texts.length; i += 200) {
        const batch = texts.slice(i, i + 200);
        const res = await fetch(`${this.baseUrl}/api/sentiment`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ texts: batch }),
          signal: AbortSignal.timeout(2000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as { results: Array<{ label: Sentiment; confidence: number }> };
        if (body.results?.length !== batch.length) throw new Error('unexpected response');
        results.push(...body.results.map((r) => ({ label: r.label, confidence: r.confidence, source: 'ml' as const })));
      }
      return results;
    } catch (error) {
      this.logger.debug(`Python sentiment unavailable (${(error as Error).message}); using keyword rules.`);
      return texts.map((text) => ({ label: ruleBasedSentiment(text), confidence: null, source: 'rules' as const }));
    }
  }
}
