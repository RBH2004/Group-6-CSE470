/**
 * Every business threshold in one reviewable place.
 * Services import `businessRules` instead of hard-coding numbers.
 */
export const businessRules = {
  // C5 – community verification
  verificationThreshold: 3.0, // sum of confirm-vote trust weights needed to verify
  disputesForModeration: 2, // this many disputes sends a submission to moderators

  // Trust scores (C5)
  minTrust: 0.2,
  maxTrust: 3.0,
  baselineTrust: 1.0, // every new account starts here
  trustRewardVerified: 0.2, // submitter gains this when their price is verified
  trustPenaltyRejected: 0.3, // submitter loses this when their price is rejected

  // C4 – price submission
  duplicateWindowHours: 24, // same user + same listing within this window = duplicate
  maxPercentDeltaForFlag: 0.6, // > 60 % away from the verified median = auto-flag
  medianWindowDays: 30, // verified observations used for that median
  staleDays: { online: 14, inStore: 30 }, // oldest observation date accepted per channel kind
  maxEvidenceFiles: 3,
  maxEvidenceBytes: 5 * 1024 * 1024, // 5 MB per file
  allowedEvidenceMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],

  // C1 – search
  maxSearchResults: 100,

  // C2 – price history & buy timing
  // The SRS (R2) says the badge uses 90-day percentiles. The member-1 study guide
  // and SRS summary mention a 30-day window; we follow the SRS (90 days) and keep
  // 30 days as the short chart window.
  historyWindowsDays: [30, 90],
  buyTimingWindowDays: 90,
  buyTimingLowPercentile: 25, // at or below P25 -> "Good"
  buyTimingHighPercentile: 75, // at or above P75 -> "High"
  minObservationsForStats: 5, // fewer verified points -> "Not enough data" (C2, C3)

  // C3 – fake discount checker
  inflationWindowDays: 30, // look-back window for the highest verified price

  // C6 – watchlist alerts
  alertCheckMinutes: 15, // the cron job runs every 15 minutes

  // C7 – concerns
  escalationDays: 5, // no brand reply after 5 days -> Escalated

  // C8 – reviews
  minRating: 1,
  maxRating: 5,

  // ---------- Brand & enterprise features (B1–B10) ----------

  // B1 – brand verification & team
  inviteExpiryHours: 72, // a team invite link stops working after 72 hours

  // B5 / B8 / P7 – privacy: brands only see aggregates that cover this many distinct customers
  minAggregateCustomers: 5,

  // B3 – competitor benchmarking
  autoMatchPriceBand: 0.35, // auto-suggested competitors cost within ±35 % of our product
  benchmarkPeriodsDays: [30, 90, 180],

  // B6 – gateway products
  gatewayRepeatWindowDays: 90, // a "repeat" purchase must come within 90 days of the first one
  gatewayTopN: 10,

  // B9 – what-if pricing simulator
  minElasticityPoints: 10, // fewer weekly data points -> warning that the estimate is weak

  // B10 – subscription plans (limits themselves live in the plans table, seeded from planCatalog)
  invoicePrefix: 'BT-INV',

  // ---------- Platform & intelligence features (P1–P9) ----------

  // P1 – cross-catalog product matching
  matchAutoThreshold: 0.85, // similarity >= 0.85 -> linked automatically
  matchReviewThreshold: 0.6, // 0.60 – 0.85 -> a moderator decides; below 0.60 -> new product
  matchMinTestPairs: 100, // the labelled evaluation set must have at least this many pairs

  // P2 – price normalization & online/offline reconciliation
  vatRate: 0.05, // 5 % VAT added when a price is shown "excluding VAT"
  channelGapWindowDays: 30, // medians use verified prices from the last 30 days

  // P3 – suspicious price & manipulation detection
  anomalyZThreshold: 3, // |z| > 3 against 30-day verified prices -> flagged
  anomalyWindowDays: 30,
  anomalyMinPoints: 5, // fewer verified prices -> no z-score (not enough data)
  isolationScoreThreshold: 0.7, // isolation-forest score above this also counts as an outlier (Python only)
  burstMaxPerHour: 10, // more than 10 submissions in one hour from one account -> flagged
  collusionMinMutualConfirms: 3, // two accounts confirming each other 3+ times -> flagged
  anomalyScanMinutes: 60, // the scheduled scan runs every hour

  // P4 – contributor & source trust levels (score thresholds, lowest first)
  trustLevels: [
    { level: 'Restricted', min: 0 },
    { level: 'Newcomer', min: 0.6 },
    { level: 'Contributor', min: 1.2 },
    { level: 'Trusted', min: 2.0 },
    { level: 'Guardian', min: 2.6 },
  ],
  trustRestoreOnAppeal: 0.3, // an overturned rejection gives the penalty back
  trustPenaltyManipulation: 0.5, // confirmed burst / collusion costs more than one bad price

  // P5 – price forecast
  forecastHorizonDays: 14,
  forecastMinObservations: 30, // only variants with 30+ verified observations get a forecast
  forecastStableBandPct: 2, // expected change within ±2 % -> "Stable"
  forecastBacktestDays: 14, // the last 14 days are held out to measure MAPE

  // P6 – moderation & disputes
  minReasonLength: 5, // every moderator action needs a written reason
  appealWindowDays: 14, // a decision can be appealed within 14 days

  // P7 – privacy (minAggregateCustomers above is shared with B5/B8)
  exportFormatVersion: 1,
} as const;
