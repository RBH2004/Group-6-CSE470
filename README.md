# BrandTruth

BrandTruth is a Bangladesh-focused price-transparency platform built for the CSE470 MVC course project: a NestJS REST API (controllers + services), TypeORM models on MySQL 8 or SQLite, and a React + Vite client, covering product discovery, price verification, alerts, concerns, reviews and basket optimization.

## Short plan

1. Build the shared foundation: database models, seed data, real login with roles.
2. Implement C1 search and comparison, then C3 fake discount detection and C8 reviews.
3. Add C2, C4, and C5 around the verification flow.
4. Complete C6 alerts, C7 concern handling, and the final C9 basket optimizer.
5. Validate each phase with focused tests and keep the code readable for a viva.

## Architecture (MVC)

| Layer | Where | What it does |
|---|---|---|
| **Model** | `src/entities/*.ts` | TypeORM `@Entity` classes = database tables |
| **Controller** | `src/**/*.controller.ts` | HTTP only: read the request, call a service, return JSON |
| **Service** | `src/**/*.service.ts` | Business rules, transactions, repositories |
| **Rules** | `src/common/rules.config.ts`, `src/common/community-rules.ts` | Every threshold in one place + pure, unit-tested rule functions |
| **View** | `frontend/src/App.tsx` (React) | Calls `/api/*` |
| **DTOs** | `src/**/dto/*.ts` | `class-validator` rules for request bodies |

```text
src/
  entities/        Model: User, Brand, Category, Unit, Product, ProductVariant, Region, Channel,
                   Store, Listing, PriceObservation, PriceSubmission, Evidence, VerificationVote,
                   TrustScoreEvent, ModerationFlag, WatchlistAlert, Notification, Concern, ConcernMessage,
                   Review, ReviewReport, Basket, BasketItem,
                   governance.entities.ts (P1–P9): MatchCandidate, PriceForecast, ModerationAction,
                   Appeal, DataRequest, AuditLog
  database/        database.config.ts (MySQL / SQLite switch), seed/ (seed script + catalog data)
  auth/            register / login / logout / me, bcrypt, SessionAuthGuard, RolesGuard, @Roles, @CurrentUser
  submission/      C4 – price submission, evidence upload, duplicate guard, median check
  verification/    C5 – trust-weighted votes
  moderation/      P6 – one moderation console (submissions, anomalies, accounts, reviews, matches), appeals
  matching/        P1 – product matching (GTIN, text similarity), CSV listing import, review queue
  anomaly/         P3 – price outliers (z-score / isolation forest), bursts, collusion rings
  reputation/      P4 – contributor levels, badges, source reliability
  forecast/        P5 – 14-day price forecasts (Holt), nightly refresh, backtest MAPE
  privacy/         P7 – data export, account deletion (anonymises), privacy rules
  provenance/      P8 – "Why verified?" trail for every price
  audit/           P8 – append-only, hash-chained audit log
  admin/           P9 – health dashboard, master data (activate / deactivate), user roles
  ml/              MlClient: calls the Python service with a timeout, falls back to NestJS rules
  catalog/         C1 search & comparison (CatalogService), C2 history & buy timing (PriceAnalyticsService)
  discount/        C3 fake discount checker
  watchlist/       C6 alerts + 15-minute cron job
  notification/    in-app notifications + optional email (nodemailer)
  concern/         C7 concern threads, brand scoping, 5-day escalation cron job
  review/          C8 reviews, ratings, review reports
  basket/          C9 saved baskets
  api/             health check + Python bridge (the old store scraper is removed)
  common/          rules.config.ts and pure, unit-tested rule functions:
                   price-analytics.ts (C2), discount-check (C3), watchlist (C6),
                   engagement-rules.ts (C7/C8), basket.service.ts = BasketOptimizerService (C9)
```

## Entity diagram

```text
User ──< PriceSubmission >── Listing >── Store >── Channel
  │         ├──< Evidence                   └──── Region
  │         ├──< VerificationVote >── User (voter)
  │         └──< ModerationFlag
  ├──< TrustScoreEvent
  ├──< WatchlistAlert >── Product
  ├──< Notification
  ├──< Concern >── Product ──< ConcernMessage
  ├──< Review >── Product          Review ──< ReviewReport >── User (reporter)
  └──< Basket ──< BasketItem >── ProductVariant

Promotion >── Listing   (C3)

Category ──< Product >── Brand
               └──< ProductVariant >── Unit
                        └──< Listing ──< PriceObservation

P1–P9:  MatchCandidate >── Product / ProductVariant      PriceForecast >── ProductVariant
        ModerationAction >── User (moderator) ──< Appeal  DataRequest >── User
        AuditLog (append-only; each row stores the hash of the previous row)
```

## Setup

### 1. Install

```bash
npm install
npm --prefix frontend install
```

### 2. Database

SQLite works with no setup. For MySQL 8, copy `.env.example` to `.env` and set:

```env
DB_TYPE=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your-password
DB_NAME=brandtruth
```

### 3. Seed (drops and recreates all tables)

```bash
npm run seed
```

This loads 200 products (262 variants), 17 stores in 5 regions, ~35,000 price observations covering 6 months, demo users, reviews, alerts, concerns and demo submissions. With MySQL it creates the `brandtruth` database if it does not exist.

### 4. Run

```bash
npm run start:server   # NestJS API on http://localhost:3000  (health: /api/health)
npm run start:client   # React client on http://localhost:5173
npm run start:python   # optional Python service on http://127.0.0.1:5001
```

### Demo accounts (seeded, password `BrandTruth@123` for all)

| Email | Role | Trust |
|---|---|---|
| admin@brandtruth.test | admin | 3.0 |
| moderator@brandtruth.test | moderator | 2.5 |
| brand@brandtruth.test | brand_admin | 1.0 |
| nabila@brandtruth.test | customer | 1.0 |
| rahim@brandtruth.test | customer | 1.4 |
| tahmid@brandtruth.test | customer | 1.8 |
| sadia@brandtruth.test | customer | 0.6 |
| farhana@brandtruth.test | customer (has a pending Samsung analyst invite) | 2.2 |
| analyst@brandtruth.test | brand_analyst (Samsung, read-only) | 1.0 |
| pran@brandtruth.test | customer (Pran brand application waiting for the admin) | 1.0 |
| rafi@brandtruth.test | customer (burst-flagged: 11 submissions in an hour) | 1.0 |
| kamal@brandtruth.test / jamal@brandtruth.test | customers (flagged as a collusion pair) | 1.0 |

## C4 / C5 rules (all values in `src/common/rules.config.ts`)

**C4 – Price submission** (`POST /api/submissions`, multipart form, login required)
- 1–3 evidence files (field `evidence`): JPEG, PNG, WEBP or PDF, max 5 MB each. The real type is checked from the file's first bytes, not just the browser's MIME type. Files get random names under `uploads/evidence/`.
- Observed date can't be in the future or older than 14 days (online) / 30 days (in store).
- **Duplicate guard:** the same user can't report the same product variant at the same store twice within 24 hours (409 Conflict).
- **Sanity check:** if the price is more than 60% away from the median of verified prices for that variant in the last 30 days, it goes straight to `UnderReview` and the moderator queue.
- Otherwise it starts as `Pending`. `GET /api/submissions` = My Submissions.

**C5 – Community verification** (`GET /api/verification`, `POST /api/verification/:id/vote`)
- Login required, one vote per user per submission (unique index), no voting on your own submission, only `Pending` submissions.
- A vote's weight is the voter's trust score at that moment.
- Disputes ≥ 2 → `UnderReview` (moderator queue). Otherwise confirm score ≥ 3.0 → `Verified`.
- Verified: the price is added to the price history and the listing's current price; submitter trust +0.2.
- Rejected by a moderator: submitter trust −0.3. Trust is always kept between 0.2 and 3.0, and every change is logged in `trust_score_events`.

**Moderation** (P6 console, moderator or admin only): `GET /api/moderation/summary`, `GET /api/moderation/cases?kind=`, `POST /api/moderation/cases/:kind/:id/decide` with `{ "decision", "note" }` (note of at least 5 characters is required), `GET /api/moderation/actions`, `GET /api/moderation/appeals`, `POST /api/moderation/appeals/:id/decide`. Users see their own decisions at `GET /api/my-decisions` and appeal with `POST /api/my-decisions/:actionId/appeal` within 14 days (a different moderator decides).

## C1–C3, C6–C9 rules

**C1 – Search** (`GET /api/products?q=&category=&brand=&channel=&region=&minPrice=&maxPrice=&verifiedOnly=true&sort=unit|price|name`)
- Filters combine. Channel, region and verified-only filter the store listings; a product with no matching listing is dropped. The price range applies to the cheapest offer.
- `sort=unit` (default): cheapest per kg / litre / piece first, using `PriceNormalizationService.perUnitPrice`.
- Each price row has `verified` and `stale` (older than 14 days online / 30 days in a shop). Unknown slug → 404.

**C2 – History & buy timing** (`GET /api/products/:slug/history?days=30|90&variantId=`)
- Chart = verified prices only, per channel, with low / mean / high.
- Badge = cheapest current verified price vs the **90-day** P25 / P75 of the same variant: Good ≤ P25, High ≥ P75, Fair between, "Not enough data" below 5 verified prices.
- Note: the SRS (R2) says 90-day percentiles; the member-1 study guide says 30 days. We follow the SRS and keep 30 days as a chart option.

**C3 – Discount checker** (`POST /api/discount-check` `{ productId, variantId?, claimedOriginalPrice, currentPrice }`)
- Only rows with `verified: true` from the last 30 days count. Fewer than 5 → "Insufficient data". "Was" price above the 30-day high → "Inflated", else "Genuine", with the store, date and channel of the high.
- Listed promotions (`Promotion` table, `GET /api/promotions`, `GET /api/promotions/:id/check`, `POST /api/promotions` for moderators and brand accounts) use the same rule with the 30 days **before the promotion started**.

**C6 – Watchlist** (`GET/POST /api/watchlist`, `PATCH /api/watchlist/:id` to edit or pause, `DELETE`, notifications at `/api/notifications`)
- Target price **or** percentage drop (from the lowest verified price when the alert is set).
- Cron every 15 minutes: uses only listings whose latest price is verified; fires once, re-arms when the price rises above the threshold; paused alerts are skipped. `POST /api/watchlist/run-check` (moderator) runs it now.
- Each alert creates an in-app notification; email is sent too when `SMTP_HOST` is set.

**C7 – Concerns** (`/api/concerns`, `/:id`, `/:id/messages`, `/:id/resolve`, `/:id/rating`)
- States: Open → Responded (brand reply) → Resolved (customer or moderator). Open with no brand reply for 5 days → Escalated (hourly cron; `POST /api/concerns/run-escalation` runs it now).
- Brand accounts (`users.brandId`) see only their brand's products; customers appear as "Customer #C-0001" and emails / phone numbers are removed.
- The customer can rate the brand's handling 1–5 after it replied.

**C8 – Reviews** (`GET/POST/DELETE /api/products/:productId/reviews`, `POST /api/reviews/:id/report`, review reports are handled in the moderation console, `kind=review`)
- One review per user per product (unique index); posting again edits it. Rating must be a whole number 1–5.
- Average + 1–5 distribution. Reports go to moderators, who keep or remove (hide) the review.
- Sentiment: every comment is sent to the Python service (`POST :5001/api/sentiment`), a Multinomial Naive Bayes classifier trained at start-up on `python-service/data/sentiment_train.csv` (stdlib only). If Python is offline the NestJS keyword rules in `src/common/sentiment-rules.ts` label it instead (NFR-7). Brand accounts get anonymous per-product counts at `GET /api/reviews/insights`.

**C9 – Basket** (`POST /api/basket/optimize`, saved baskets at `/api/baskets`)
- Verified prices only; items with no verified price are flagged and left out.
- Single-store plan and split plan; every store's delivery fee is added **once** per store used. The split plan tries every combination of stores (up to 16).

## B1–B10 brand and enterprise rules (see `TEAM_SUMMARY_B1-B10.md`)
- Brand tools live under `/api/brand/*` and need a **verified** brand (`BrandGuard`). Brand Admins can change things; Brand Analysts can only read (`@BrandAdminOnly()` routes return 403).
- B1: applications need a work email on the official domain and a trade licence file; rejection needs a reason; invites expire after 72 hours.
- B2: price feed CSV `sku, channel, store, price`, row-by-row report, re-upload updates in place, shoppers see "Brand-declared".
- B3: price index = own ÷ competitor average × 100; tracked competitors capped by plan.
- B4: hourly MAP/MSRP scan of verified seller prices; New → Acknowledged → Resolved; no duplicate open violations; team notified.
- B5/B8: aggregates only; any number covering fewer than 5 customers is suppressed.
- B6: orders CSV with SHA-256 customer ids, hashed again with `HASH_PEPPER`; score = first-purchase share × 90-day repeat rate × normalised follow-on spend; top 10.
- B7: same honesty rule as C3 before saving; before / during / after windows of equal length.
- B9: log-log regression elasticity; warning under 10 data points.
- B10: Free / Pro limits enforced on the server; plan changes only after a successful sandbox payment; invoice per payment.

## P1–P9 platform and intelligence rules (see `TEAM_SUMMARY_P1-P9.md`)
- P1 matching: valid GTIN wins; otherwise 0.5 title + 0.2 brand + 0.3 specs similarity (×0.7 if model numbers clash). ≥ 0.85 auto-link, 0.60–0.85 review queue, below 0.60 new product. Routes `/api/matching/*`.
- P2 prices: `POST /api/normalize` adds 5% VAT when missing, splits multipacks, adds delivery; `GET /api/products/:slug/channel-gap` compares online vs in-store.
- P3 anomalies (`/api/anomaly/scan`, `/check`): |z| > 3 (Python isolation forest score ≥ 0.7 when online), more than 10 submissions in an hour, 3+ mutual confirmations between the same pair.
- P4 reputation: levels Restricted / Newcomer / Contributor / Trusted / Guardian with vote weights; badges; source score (confirmed + 1) ÷ (total + 2). `GET /api/reputation/*`.
- P5 forecasts: Holt smoothing (α 0.3, β 0.1), needs 30 observations, 14 days ahead, ±2% = stable, nightly at 02:30. `GET /api/products/:slug/forecast`.
- P6 moderation: see above.
- P7 privacy: `/api/privacy/rules`, `/export`, `/requests`, `POST /api/privacy/delete` (password + "DELETE"; the account is anonymised, prices kept).
- P8 provenance and audit: `GET /api/observations/:id/provenance` and `/api/listings/:id/provenance`; audit log at `GET /api/audit`, chain check at `GET /api/audit/verify`.
- P9 admin: `/api/admin/health`, `/api/admin/master/:type`, `/api/admin/users`.
- Python service (`PYTHON_SERVICE_URL`, default `http://localhost:5001`) runs matching, anomaly and forecast models; set `ML_DISABLED=true` to use only the NestJS rules.

## Testing

```bash
npm test
```

Unit tests cover every pure rule (`src/common/*.spec.ts`) including the SRS §8 test cases; `src/engagement.integration.spec.ts` runs the C6–C9 services and `src/brand.integration.spec.ts` the B1–B10 services and `src/platform.integration.spec.ts` the P1–P9 services against an in-memory SQLite database (`src/common/platform-rules.spec.ts` covers the P rules). 125 tests in total. Python model tests: `cd python-service && python -m unittest`.

## Notes

- `DB_SYNCHRONIZE=true` (the default) creates tables from the entity classes. A production system would use migrations.
- The original files from before the database work are in `_backup-2026-12-09-before-database/` (not compiled).
