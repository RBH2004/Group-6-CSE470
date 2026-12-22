import { Injectable } from '@nestjs/common';
import { DiscountService } from '../discount/discount.service.js';

/**
 * Bridge to the optional Python service on port 5001 (with rule-based fallbacks, NFR-7).
 * The customer features now live in their own modules:
 *   C1/C2 catalog/, C3 discount/, C4 submission/, C5 verification/,
 *   C6 watchlist/ + notification/, C7 concern/, C8 review/, C9 basket/.
 */
@Injectable()
export class ApiService {
  constructor(private readonly discountService: DiscountService) {}

  // ---------- Python service bridge (unchanged behaviour) ----------

  async checkPythonHealth(): Promise<any> {
    try {
      const res = await fetch('http://127.0.0.1:5001/health', { signal: AbortSignal.timeout(2000) });
      return await res.json();
    } catch {
      return { status: 'offline', message: 'Python service is not currently running on port 5001.' };
    }
  }

  async predictFakeDiscountWithPython(claimedOriginalPrice: number, currentPrice: number, history?: any[], productId?: number) {
    try {
      const payload = {
        claimed_original_price: claimedOriginalPrice,
        current_price: currentPrice,
        history: history ?? (productId ? await this.discountService.verifiedHistory(productId) : []),
      };
      const res = await fetch('http://127.0.0.1:5001/api/predict-fake-discount', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(3000),
      });
      return await res.json();
    } catch {
      return {
        verdict: claimedOriginalPrice > currentPrice * 1.15 ? 'INFLATED_FAKE' : 'GENUINE',
        fallback: true,
        message: 'Python ML service offline, rendered via NestJS baseline rules.',
      };
    }
  }
}
