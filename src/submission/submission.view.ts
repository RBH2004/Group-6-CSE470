import { businessRules } from '../common/rules.config.js';
import type { PriceSubmission } from '../entities/community.entities.js';

/**
 * The "view model" sent to the React client for a submission.
 * Expects the submission loaded with listing.variant.product, listing.store.channel/region and evidence.
 */
export function toSubmissionView(submission: PriceSubmission) {
  const listing = submission.listing;
  const variant = listing?.variant;
  return {
    id: submission.id,
    productId: variant?.product?.id ?? null,
    productName: variant?.product?.name ?? 'Unknown product',
    variantLabel: variant?.label ?? '',
    store: listing?.store?.name ?? 'Unknown store',
    channel: listing?.store?.channel?.name ?? null,
    region: listing?.store?.region?.name ?? null,
    price: submission.price,
    observedAt: submission.observedAt,
    date: submission.observedAt instanceof Date ? submission.observedAt.toISOString().slice(0, 10) : String(submission.observedAt),
    status: submission.status,
    note: submission.note,
    referenceMedian: submission.referenceMedian,
    deviationPercent: submission.deviation === null ? null : Math.round(submission.deviation * 1000) / 10,
    flagReason: submission.flagReason,
    confirmScore: submission.confirmScore,
    disputeCount: submission.disputeCount,
    threshold: businessRules.verificationThreshold,
    submittedBy: submission.user ? { id: submission.user.id, name: submission.user.name, trustScore: submission.user.trustScore } : null,
    evidence: (submission.evidence ?? []).map((file) => ({
      id: file.id,
      kind: file.kind,
      originalName: file.originalName,
      url: `/api/submissions/${submission.id}/evidence/${file.id}`,
    })),
    createdAt: submission.createdAt,
    decidedAt: submission.decidedAt,
  };
}

export type SubmissionView = ReturnType<typeof toSubmissionView>;

/** Relations needed by toSubmissionView – pass to repository.find({ relations }). */
export const submissionViewRelations = {
  user: true,
  evidence: true,
  listing: { variant: { product: true }, store: { channel: true, region: true } },
} as const;
