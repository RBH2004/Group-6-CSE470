# Member 1 Study Guide: Product Discovery, Catalog, Market Trends & Normalization

> **Team Equal 4-Part Division (28 Features Total = 7 Features per Member)**
> - **Member 1 (7):** C1, C2, P2, B2, B3, B5, P9
> - **Member 2 (7):** C4, C5, P4, P6, P8, B1, B4
> - **Member 3 (7):** C3, B7, B8, B9, P1, P3, P5
> - **Member 4 (7):** C6, C7, C8, C9, B6, B10, P7

---

## Assigned Features (7 of 28)

1. **C1 – Unified Product Search & Price Comparison** (`feature-C1-product-search/`)
   - Search by keyword and combine filters for category, brand, channel, region, price range (`minPrice`/`maxPrice`), and `verifiedOnly`.
   - Sorts cheapest first per standard unit (`kg`, `l`, `pcs`) via `PriceNormalizationService.perUnitPrice`.
   - Flags stale observations (> 14 days online, > 30 days in store) and returns `404` on unknown product slugs.
2. **C2 – Price History & Buy-Timing Indicator** (`feature-C2-price-history/`)
   - Plots verified price trends over `30` or `90` days per channel with low, mean, and high statistics.
   - Compares today's cheapest verified price against the **90-day P25 / P75** percentiles (`Good` <= P25, `High` >= P75, `Fair` in between, or `Not enough data` when fewer than 5 verified points exist).
3. **P2 – Price Normalization & Online-Offline Reconciliation** (`feature-P2-price-normalization-reconciliation/`)
   - `PriceNormalizationService` (`parsePack`, `normalizeOffer`, `perUnitPrice`) parses multipacks like `"2 x 500 g"`, adds 5% VAT when excluded, adds delivery fee, and rejects unit mismatches (e.g., `g` vs `l`) with HTTP `400`.
   - `ChannelGapService` computes the regional in-store median minus online median over the last 30 days of verified prices.
4. **B2 – Brand Catalog & Official Price Feed** (`feature-B2-brand-catalog-feed/`)
   - Lets verified Brand Admins manage products, variants (`sku`, `gtin`, `msrp`), and upload official price feeds via CSV (`sku, channel, store, price`).
   - Returns a row-by-row import report (imported, updated, unchanged, rejected) and updates existing official prices in place without duplicating listings.
5. **B3 – Competitor Benchmarking** (`feature-B3-competitor-benchmarking/`)
   - Computes `price index = own avg verified price / competitors avg x 100` across 30 / 90 / 180 days, per channel and overall, plus auto-suggested category equivalents within +-35% unit price.
   - Enforces plan caps on tracked competitors (Free: 3, Pro: 25).
6. **B5 – Market Trend & Demand Dashboard** (`feature-B5-market-trends-demand/`)
   - Aggregates category price trends and anonymized `DemandEvent` signals (searches, product views, watchlist adds, alerts) with weekly charts, date/region/category filters, and CSV export.
   - Suppresses any aggregate covering fewer than 5 distinct customers (`minAggregateCustomers = 5`).
7. **P9 – Admin Dashboard & Master Data** (`feature-P9-admin-master-data/`)
   - `AdminHealthService` reports database coverage, verification rates, open flags, appeals, pending brand approvals, Python ML status, and audit chain integrity.
   - `MasterDataService` and `AdminUsersService` let admins manage categories, units, regions, channels, and stores (activate/deactivate/unused delete) and toggle user roles (`customer` <-> `moderator`).

---

## Subfolders & Files in `member-1-product-discovery/`

- `feature-C1-product-search/` — `catalog.controller.ts`, `catalog.service.ts`, `catalog.module.ts`, `search-products.dto.ts`, `catalog.entities.ts`, `CatalogView.tsx`
- `feature-C2-price-history/` — `price-analytics.service.ts`, `price-analytics.ts`, `price-analytics.spec.ts`, `price-observation.entity.ts`, `PriceChart.tsx`
- `feature-P2-price-normalization-reconciliation/` — `price-normalization.service.ts`, `price-normalization.service.spec.ts`, `reconciliation.ts`, `channel-gap.service.ts`, `normalize.dto.ts`, `CalculatorPage.tsx`
- `feature-B2-brand-catalog-feed/` — `brand-catalog.controller.ts`, `brand-catalog.service.ts`, `brand-catalog.module.ts`, `brand-catalog.dto.ts`, `price-feed-rules.ts`, `CatalogFeedPage.tsx`
- `feature-B3-competitor-benchmarking/` — `benchmark.controller.ts`, `benchmark.service.ts`, `benchmark.module.ts`, `benchmark.dto.ts`, `benchmark-rules.ts`, `CompetitorsPage.tsx`
- `feature-B5-market-trends-demand/` — `market-trends.controller.ts`, `market-trends.service.ts`, `market-trends.module.ts`, `market-trends.dto.ts`, `demand-event.service.ts`, `analytics.module.ts`, `TrendsPage.tsx`
- `feature-P9-admin-master-data/` — `admin.controller.ts`, `admin-health.service.ts`, `master-data.service.ts`, `admin-users.service.ts`, `admin.module.ts`, `admin.dto.ts`, `AdminDashboardPage.tsx`, `MasterDataPage.tsx`

---

## API Routes Owned

- **C1 / C2 / P2 (`CatalogController`):** `GET /api/products`, `GET /api/catalog/filters`, `GET /api/products/:slug`, `GET /api/products/:slug/history`, `GET /api/products/:slug/channel-gap`, `POST /api/normalize`
- **B2 (`BrandCatalogController`):** `/api/brand/catalog/*`
- **B3 (`BenchmarkController`):** `/api/brand/benchmark/*`
- **B5 (`MarketTrendsController`):** `/api/brand/trends/*`
- **P9 (`AdminController` & `MasterDataOptionsController`):** `/api/admin/*`, `/api/master-data/options`

---

## Top 7 Viva Questions & Answers

1. **C1 — How does BrandTruth compare different pack sizes fairly in search?**
   - `PriceNormalizationService.perUnitPrice` converts grams/kilograms to price per `kg`, millilitres/litres to price per `l`, and counts to `pcs`. Searching with `sort=unit` ranks a 1 kg bag at ৳110 ahead of a 500 g bag at ৳60 (৳120/kg).
2. **C2 — How is the Buy-Timing badge calculated?**
   - `PriceAnalyticsService` takes the variant's verified observations over the last 90 days (`buyTimingWindowDays = 90`). With at least 5 points, it compares today's cheapest verified price to the 25th and 75th percentiles (`Good` <= P25, `High` >= P75, `Fair` between).
3. **P2 — What does `normalizeOffer` do when comparing an online offer with an in-store shelf price?**
   - `parsePack` parses single or multipack labels (`"2 x 500 g"`), adds 5% VAT if `vatIncluded` is false, adds `deliveryFee`, and divides by total normalized units. Mismatched dimensions (e.g., `g` vs `l`) throw a validation error (`400`).
4. **B2 — How does the official price feed avoid duplicate listings on re-upload?**
   - `BrandCatalogService` matches each CSV row by `sku`, `channel`, and `store` and updates the existing `Brand-declared` official price in place, returning a per-row status report (`imported`, `updated`, `unchanged`, `rejected`).
5. **B3 — What does a Price Index of 105 mean?**
   - `Price Index = (your average verified price / competitors' average) x 100`. A value of `105` means your brand is 5% more expensive than tracked competitors over that window.
6. **B5 — How does the Market Trend dashboard protect shopper privacy?**
   - `DemandEventService` stores one-way hashed customer keys, and `MarketTrendsService` suppresses any bucket covering fewer than `5` distinct customers (`minAggregateCustomers = 5`).
7. **P9 — What happens when an admin deactivates a store instead of deleting it?**
   - Deactivated stores keep all historical `PriceObservation` and `Listing` records for provenance and charts, while new submissions, price feeds, and listing imports reject deactivated master data.
