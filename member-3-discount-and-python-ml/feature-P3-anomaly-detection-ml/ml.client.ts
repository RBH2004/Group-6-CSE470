import { Injectable, Logger } from '@nestjs/common';

/**
 * The "MlClient" for the Python service (port 5001) used by P1 matching, P3 anomaly
 * detection and P5 forecasting. Every call has a timeout and returns null when the
 * service is offline or answers badly, so each caller falls back to its documented
 * TypeScript rules (NFR-7). C8/B8 sentiment keeps its own SentimentClient.
 */
@Injectable()
export class MlClient {
  private readonly logger = new Logger(MlClient.name);
  private readonly baseUrl = process.env.PYTHON_SERVICE_URL ?? 'http://127.0.0.1:5001';
  /** Tests and the seed script switch the network call off. */
  disabled = process.env.ML_DISABLED === 'true';

  async post<T>(path: string, body: unknown, timeoutMs = 3000): Promise<T | null> {
    if (this.disabled) return null;
    try {
      const res = await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as T;
    } catch (error) {
      this.logger.debug(`Python ${path} unavailable (${(error as Error).message}); using the TypeScript fallback.`);
      return null;
    }
  }

  async get<T>(path: string, timeoutMs = 2000): Promise<T | null> {
    if (this.disabled) return null;
    try {
      const res = await fetch(`${this.baseUrl}${path}`, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as T;
    } catch {
      return null;
    }
  }
}
