# Member 3 Study Guide: Discount Intelligence, Pricing Analytics & Python ML Services

> **Team Equal 4-Part Division (28 Features Total = 7 Features per Member)**
> - **Member 1 (7):** C1, C2, P2, B2, B3, B5, P9
> - **Member 2 (7):** C4, C5, P4, P6, P8, B1, B4
> - **Member 3 (7):** C3, B7, B8, B9, P1, P3, P5
> - **Member 4 (7):** C6, C7, C8, C9, B6, B10, P7

---

## Assigned Features (7 of 28)

1. **C3 – Fake Discount Checker & Listed Promotions** (`feature-C3-fake-discount-checker/`)
   - Evaluates a store's claimed `"Was"` price against verified prices from the last **30 days** (`inflationWindowDays = 30`).
   - Returns `Insufficient data` when fewer than `5` verified points exist, `Inflated` (with store/date/channel evidence) if the claimed original price exceeds the 30-day verified high, or `Genuine` otherwise. Also evaluates seeded/created `Promotion` banners against the 30 days before each promotion started.
2. **B7 – Brand Promotion Performance & Honesty Pre-Check** (`feature-B7-promotion-performance/`)
   - Runs the C3 honesty check **before** a brand saves a promotion; warns and blocks inflated promos unless explicitly confirmed (and records the pre-check verdict).
   - Compares equal-length **before / during / after** windows across average verified price, views, watchlist adds, daily demand, reviews, rating, and concerns.
3. **B8 – Sentiment & Perception Insights (ML)** (`feature-B8-sentiment-insights-ml/`)
   - Classifies review and concern text via the Python **Multinomial Naive Bayes** classifier (`python-service/sentiment.py`, trained on `sentiment_train.csv` with negation handling), falling back seamlessly to `src/common/sentiment-rules.ts` if Python is offline.
   - Extracts topic themes (`themes.ts`), tracks monthly sentiment trends, and enforces privacy (`minAggregateCustomers = 5`, PII stripped from quotes).
4. **B9 – What-If Pricing Simulator** (`feature-B9-pricing-simulator/`)
   - Fits a **log-log OLS regression** (`ln(quantity) = a + b * ln(price)`) over 26 weeks of demand signals or uploaded sales (`src/common/elasticity.ts`), where `b` is price elasticity.
   - Predicts quantity and revenue curves across candidate prices and warns when fewer than `10` data points (`minElasticityPoints = 10`) are available.
5. **P1 – Cross-Catalog Product Matching (ML)** (`feature-P1-product-matching-ml/`)
   - Matches imported store listings (`CSV` or JSON) to existing catalog products using exact valid **GTIN** first, or `0.5 * title + 0.2 * brand + 0.3 * specs` similarity (`x 0.7` when model numbers clash, so `A05` never matches `A15`).
   - Thresholds: `>= 0.85` auto-links, `0.60–0.85` goes to moderator review, `< 0.60` creates a new product. Evaluated against `python-service/data/match_pairs.csv` (`GET /api/matching/evaluation`).
6. **P3 – Suspicious Price & Manipulation Detection (ML)** (`feature-P3-anomaly-detection-ml/`)
   - Detects three manipulation patterns on submissions/votes and via an hourly cron scan:
     1. **Price outliers:** `|z| > 3` against 30-day verified prices (with Python Isolation Forest score `> 0.7`).
     2. **Submission bursts:** `> 10` submissions in 60 minutes from one account.
     3. **Collusion rings:** `>= 3` mutual confirmations between two accounts.
   - `MlClient` (`src/ml/ml.client.ts`) calls Python (`http://127.0.0.1:5001`) with a short timeout and automatically falls back to TypeScript rules if offline (NFR-7).
7. **P5 – 14-Day Price Forecast (ML)** (`feature-P5-price-forecast-ml/`)
   - Uses **Holt's linear exponential smoothing** (`alpha = 0.3`, `beta = 0.1`) on daily median verified prices for variants with `>= 30` verified observations (`forecastMinObservations = 30`).
   - Predicts 14 days ahead (`Likely to drop`, `Stable` within `+-2%`, or `Likely to rise`), computes 14-day holdout **MAPE** backtest accuracy, and refreshes nightly at `02:30`.

---

## Subfolders & Files in `member-3-discount-and-python-ml/`

- `feature-C3-fake-discount-checker/` — `discount.controller.ts`, `discount.service.ts`, `promotion.service.ts`, `discount.module.ts`, `check-discount.dto.ts`, `promotion.dto.ts`, `discount-check.service.ts`, `discount-check.service.spec.ts`, `promotion.entity.ts`, `DiscountView.tsx`
- `feature-B7-promotion-performance/` — `brand-promotion.controller.ts`, `brand-promotion.service.ts`, `brand-promotion.module.ts`, `brand-promotion.dto.ts`, `promotion-performance.ts`, `PromotionsPage.tsx`
- `feature-B8-sentiment-insights-ml/` — `brand-sentiment.controller.ts`, `brand-sentiment.service.ts`, `brand-sentiment.module.ts`, `themes.ts`, `sentiment-rules.ts`, `sentiment-rules.spec.ts`, `sentiment.client.ts`, `sentiment.py`, `test_sentiment.py`, `SentimentPage.tsx`
- `feature-B9-pricing-simulator/` — `pricing-simulator.controller.ts`, `pricing-simulator.service.ts`, `pricing-simulator.module.ts`, `simulator.dto.ts`, `elasticity.ts`, `SimulatorPage.tsx`
- `feature-P1-product-matching-ml/` — `matching.controller.ts`, `matching.service.ts`, `matching.module.ts`, `matching.dto.ts`, `matching-rules.ts`, `matching.py`, `MatchingPage.tsx`
- `feature-P3-anomaly-detection-ml/` — `anomaly.controller.ts`, `anomaly.service.ts`, `anomaly.module.ts`, `anomaly-rules.ts`, `ml.client.ts`, `ml.module.ts`, `api.controller.ts`, `api.service.ts`, `api.module.ts`, `app.py`, `anomaly.py`, `DataServicesPage.tsx`
- `feature-P5-price-forecast-ml/` — `forecast.controller.ts`, `forecast.service.ts`, `forecast.module.ts`, `forecast.ts`, `forecast.py`, `test_platform_ml.py`

---

## API Routes Owned

- **C3 (`DiscountController`):** `POST /api/discount-check`, `GET /api/promotions`, `GET /api/promotions/:id/check`, `POST /api/promotions`
- **B7 (`BrandPromotionController`):** `/api/brand/promotions/*`
- **B8 (`BrandSentimentController`):** `/api/brand/sentiment/*`
- **B9 (`PricingSimulatorController`):** `/api/brand/simulator/*`
- **P1 (`MatchingController`):** `/api/matching/*`
- **P3 & Python Bridge (`AnomalyController`, `ApiController`):** `/api/anomaly/*`, `/api/python/status`, `/api/python/predict-discount`
- **P5 (`ForecastController`):** `GET /api/products/:slug/forecast`, `POST /api/forecast/refresh`
- **Python Microservice (`python-service/app.py` on `:5001`):** `/health`, `/api/sentiment`, `/api/match`, `/api/match/evaluate`, `/api/anomaly`, `/api/forecast`, `/api/predict-fake-discount`

---

## Top 7 Viva Questions & Answers

1. **C3 — How does the Fake Discount Checker determine if a discount is Inflated?**
   - It inspects only `verified` observations in the last 30 days (requiring at least 5 points). If `claimedOriginalPrice > max(verifiedPrices)`, it returns `Inflated` along with the store, date, and channel of the highest verified price.
2. **B7 — How does a brand promotion get pre-checked before launch?**
   - `BrandPromotionService` runs the same C3 historical ceiling rule on the 30 days prior to the planned start date; if it detects an inflated original price, creation pauses for explicit confirmation and records the result.
3. **B8 — How does sentiment analysis stay resilient if the Python service goes down?**
   - `SentimentClient` calls `POST http://127.0.0.1:5001/api/sentiment` (Multinomial Naive Bayes in Python stdlib) in batches of 200. On timeout or error, it falls back automatically to `sentiment-rules.ts` and records the source.
4. **B9 — How do you compute price elasticity in the What-If Pricing Simulator?**
   - `fitLogLog` applies ordinary least squares to `(ln(price), ln(quantity))` so the slope `b` is elasticity. Predicted demand at price `P` is `e^a * P^b`, and `elastic` (`b <= -1`) vs `inelastic` (`-1 < b < 0`) guidance is shown.
5. **P1 — Why does `matching.py` / `matching-rules.ts` multiply similarity by `0.7` when model numbers clash?**
   - Trigram cosine similarity on titles like `"Samsung Galaxy A15"` vs `"Samsung Galaxy A05"` is very high; penalizing differing alphanumeric model tokens prevents false auto-links across different phone models.
6. **P3 — What are the three manipulation signals detected by `AnomalyService`?**
   - Statistical/ML price outliers (`|z| > 3` or isolation score `> 0.7`), submission bursts (`> 10` submissions in 60 minutes), and collusion (`>= 3` mutual confirm votes between two users).
7. **P5 — How do you evaluate the 14-day Holt forecast accuracy?**
   - `ForecastService` holds out the last 14 days of daily median verified prices, runs Holt linear smoothing (`alpha = 0.3`, `beta = 0.1`) on the earlier history, and measures Mean Absolute Percentage Error (MAPE).
