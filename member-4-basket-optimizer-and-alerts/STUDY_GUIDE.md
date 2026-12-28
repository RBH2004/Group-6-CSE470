# Member 4 Study Guide: Engagement, Alerts, Reviews, Basket, Billing & Privacy

> **Team Equal 4-Part Division (28 Features Total = 7 Features per Member)**
> - **Member 1 (7):** C1, C2, P2, B2, B3, B5, P9
> - **Member 2 (7):** C4, C5, P4, P6, P8, B1, B4
> - **Member 3 (7):** C3, B7, B8, B9, P1, P3, P5
> - **Member 4 (7):** C6, C7, C8, C9, B6, B10, P7

---

## Assigned Features (7 of 28)

1. **C6 – Watchlist & Price-Drop Alerts** (`feature-C6-watchlist-alerts/`)
   - Customers arm alerts using either a fixed `targetPrice` or a `%` drop from `baselinePrice` (lowest verified price when armed), and can edit, pause/resume, or delete alerts.
   - A **15-minute cron job** (`WatchlistAlertService`) checks verified prices only, fires once per drop (creating an in-app `Notification` and optional email via `MailService`), and re-arms once the price rises above threshold.
2. **C7 – Concern Resolution & 5-Day Escalation** (`feature-C7-concern-resolution/`)
   - State machine: `Open` -> `Responded` (brand reply) -> `Resolved` (customer or moderator).
   - An hourly cron job auto-escalates `Open` concerns with no brand reply after **5 days** (`escalationDays = 5`). Brand accounts only see their own brand's products, with customers masked as `Customer #C-000x` and emails/phone numbers stripped.
3. **C8 – Customer Reviews & Ratings** (`feature-C8-reviews-ratings/`)
   - Enforces **one review per user per product** via a unique index (resubmitting updates the existing review) and whole-number ratings `1–5`.
   - Computes average rating and 1–5 star distribution, lets users report abusive reviews to the P6 moderation queue (hidden reviews leave the average), and stores ML/keyword sentiment labels.
4. **C9 – Smart Multi-Store Basket Optimizer** (`feature-C9-basket-optimizer/`)
   - `BasketOptimizerService` uses **verified prices only**, flags and omits items with no verified offer, and compares **Plan A (cheapest single store)** vs **Plan B (cheapest split across stores)**.
   - Charges each used store's delivery fee **once per store** (not per item), evaluates all subsets up to 16 stores (greedy beyond that), and supports saving/reloading baskets (`Basket`, `BasketItem`) with live price re-evaluation.
5. **B6 – Gateway Product Identification** (`feature-B6-gateway-products/`)
   - Accepts customer order CSVs where `customer_id` is already SHA-256 hashed (rejecting raw emails/IDs) and re-hashes server-side with `HASH_PEPPER`.
   - Computes `gateway score = first-purchase share x 90-day repeat rate x normalized follow-on spend`, returning the top 10 gateway products and their most common upgrade paths.
6. **B10 – Subscription Plans & Sandbox Billing** (`feature-B10-subscription-billing/`)
   - Manages **Free** (3 competitors, 200-row / 100 KB feeds, 2 exports/month) vs **Pro** (`৳4,900/month`: 25 competitors, 5,000 rows / 2 MB, 100 exports/month) plans enforced server-side.
   - Processes sandbox card payments (`4242...4242` succeeds, `4000...0002` declined, `4000...9995` insufficient funds), stores only last 4 digits, upgrades only on success, and issues invoices (`BT-INV-YYYY-XXXX`).
7. **P7 – Privacy, Data Export & Anonymization** (`feature-P7-privacy-anonymization/`)
   - Publishes active privacy rules (`minAggregateCustomers = 5`, PII stripping), exports a full JSON archive of the user's account (`GET /api/privacy/export`), and logs `DataRequest` entries.
   - Account deletion (`POST /api/privacy/delete` requiring password + `"DELETE"`) anonymizes identity (`Deleted user #id`), deletes alerts/baskets/notifications, scrubs review/concern text, and **preserves** price submissions, votes, and verified prices.

---

## Subfolders & Files in `member-4-basket-optimizer-and-alerts/`

- `feature-C6-watchlist-alerts/` — `watchlist.controller.ts`, `watchlist-alert.service.ts`, `watchlist.module.ts`, `watchlist.dto.ts`, `watchlist.service.ts`, `watchlist.service.spec.ts`, `notification.controller.ts`, `notification.service.ts`, `mail.service.ts`, `notification.module.ts`, `WatchlistView.tsx`
- `feature-C7-concern-resolution/` — `concern.controller.ts`, `concern.service.ts`, `concern.module.ts`, `concern.dto.ts`, `engagement-rules.ts`, `engagement-rules.spec.ts`, `ConcernsView.tsx`
- `feature-C8-reviews-ratings/` — `review.controller.ts`, `review.service.ts`, `review.module.ts`, `review.dto.ts`, `engagement.entities.ts`, `ReviewsPanel.tsx`
- `feature-C9-basket-optimizer/` — `basket.controller.ts`, `basket.service.ts`, `basket.module.ts`, `basket.dto.ts`, `basket-optimizer.service.ts`, `basket.service.spec.ts`, `BasketView.tsx`
- `feature-B6-gateway-products/` — `gateway.controller.ts`, `gateway.service.ts`, `gateway.module.ts`, `gateway-score.ts`, `GatewayPage.tsx`
- `feature-B10-subscription-billing/` — `billing.controller.ts`, `billing.service.ts`, `billing.module.ts`, `billing.dto.ts`, `billing-rules.ts`, `brand.entities.ts`, `BillingPage.tsx`
- `feature-P7-privacy-anonymization/` — `privacy.controller.ts`, `privacy.service.ts`, `privacy.module.ts`, `privacy.dto.ts`, `privacy-rules.ts`, `PrivacyPage.tsx`

---

## API Routes Owned

- **C6 (`WatchlistController`, `NotificationController`):** `/api/watchlist/*`, `/api/notifications/*`
- **C7 (`ConcernController`):** `/api/concerns/*`
- **C8 (`ReviewController`):** `/api/products/:productId/reviews`, `/api/reviews/:id/report`, `/api/reviews/insights`
- **C9 (`BasketController`):** `POST /api/basket/optimize`, `/api/baskets/*`
- **B6 (`GatewayController`):** `/api/brand/gateway/*`
- **B10 (`BillingController`):** `/api/brand/billing/*`
- **P7 (`PrivacyController`):** `/api/privacy/*`

---

## Top 7 Viva Questions & Answers

1. **C6 — How do percentage-drop alerts work without triggering repeatedly?**
   - When armed, `%` drop alerts snapshot `baselinePrice` (the lowest verified price at creation). The 15-minute cron checks only verified listings, triggers once when the price drops at or below the target, and only re-arms after the price climbs back above threshold.
2. **C7 — How does BrandTruth protect customer privacy inside Concern threads?**
   - Brand accounts only see concerns for their own brand's products, customer names are masked as `Customer #C-000x`, and `engagement-rules.ts` strips email addresses and phone numbers from messages shown to brands.
3. **C8 — What happens when a user submits a second review for the same product?**
   - A unique `(userId, productId)` constraint enforces one review per product; resubmitting updates the existing review, re-runs sentiment labeling, and recalculates the average rating and star distribution.
4. **C9 — How does the Smart Basket Optimizer handle delivery fees and unverified offers?**
   - It filters out all unverified prices first (reporting missing items), then compares the cheapest single-store total against every multi-store split combination where each store's delivery fee is counted **exactly once** per store used.
5. **B6 — How are customer IDs protected when brands upload order histories?**
   - Clients must pre-hash `customer_id` with SHA-256 (raw emails/IDs are rejected), and `GatewayService` hashes them a second time with `HASH_PEPPER` so no raw customer identifier is ever stored.
6. **B10 — What happens if a sandbox upgrade payment fails?**
   - `BillingService` records the declined payment attempt, leaves the brand's active subscription on `Free`, and only issues an invoice (`BT-INV-...`) and unlocks `Pro` limits upon an approved payment.
7. **P7 — Why does account deletion keep price submissions and votes instead of hard-deleting them?**
   - Verified prices and community votes form the historical market ledger and provenance trail; deleting the user scrubs PII (`Deleted user #id`, removes alerts/baskets/notifications/review text) while preserving market data integrity.
