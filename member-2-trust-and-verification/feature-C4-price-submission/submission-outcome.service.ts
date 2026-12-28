import { Injectable, Optional } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import type { SessionUser } from '../auth/session-user.js';
import { TrustService } from '../common/trust.service.js';
import { Listing } from '../entities/catalog.entities.js';
import { FlagKind, FlagStatus, ModerationFlag, PriceSubmission, SubmissionStatus } from '../entities/community.entities.js';
import { ObservationSource, PriceObservation } from '../entities/price-observation.entity.js';

/**
 * The three ways a submission can leave "Pending". Shared by community voting (C5),
 * the moderator console (P6) and appeals, so all follow exactly the same rules.
 * Every method takes the caller's EntityManager: it all happens in one transaction,
 * and every step is written to the audit trail (P8).
 */
@Injectable()
export class SubmissionOutcomeService {
  constructor(
    private readonly trustService: TrustService,
    @Optional() private readonly audit?: AuditService,
  ) {}

  /** Verified: the price becomes part of the official price history and the submitter gains trust. */
  async markVerified(manager: EntityManager, submission: PriceSubmission, source: ObservationSource, actor?: SessionUser | null): Promise<PriceObservation> {
    submission.status = SubmissionStatus.Verified;
    submission.decidedAt = new Date();
    await manager.save(submission);

    const observation = await manager.save(
      manager.create(PriceObservation, {
        listingId: submission.listingId,
        price: submission.price,
        observedAt: submission.observedAt,
        verified: true,
        source,
        submissionId: submission.id,
      }),
    );

    // Refresh the listing's cached "current price" if this is the newest observation.
    const listing = await manager.findOneByOrFail(Listing, { id: submission.listingId });
    if (!listing.lastObservedAt || submission.observedAt >= listing.lastObservedAt) {
      listing.currentPrice = submission.price;
      listing.lastObservedAt = submission.observedAt;
      listing.lastVerified = true;
      listing.lastSource = source; // a newer seller price replaces a brand-declared one (B2/B4)
      await manager.save(listing);
    }

    await this.audit?.record(
      {
        action: 'submission.verified',
        entityType: 'submission',
        entityId: submission.id,
        actor: actor ? { id: actor.id, role: actor.role } : null,
        summary: `Submission #${submission.id} verified (${source === ObservationSource.Community ? `community score ${submission.confirmScore}` : 'moderator decision'}); price ৳${submission.price} added as observation #${observation.id}.`,
        details: { observationId: observation.id, listingId: submission.listingId, price: submission.price, source, confirmScore: submission.confirmScore },
      },
      manager,
    );
    await this.trustService.applyOutcome(manager, submission.userId, true, `Submission #${submission.id} verified`, submission.id);
    return observation;
  }

  /** Rejected: nothing enters the price history and the submitter loses trust. */
  async markRejected(manager: EntityManager, submission: PriceSubmission, actor?: SessionUser | null): Promise<void> {
    submission.status = SubmissionStatus.Rejected;
    submission.decidedAt = new Date();
    await manager.save(submission);
    await this.audit?.record(
      { action: 'submission.rejected', entityType: 'submission', entityId: submission.id, actor: actor ? { id: actor.id, role: actor.role } : null, summary: `Submission #${submission.id} rejected.` },
      manager,
    );
    await this.trustService.applyOutcome(manager, submission.userId, false, `Submission #${submission.id} rejected`, submission.id);
  }

  /** Under review: voting stops and a moderator must decide (P6 queue). */
  async sendToModeration(
    manager: EntityManager,
    submission: PriceSubmission,
    reason: string,
    kind: FlagKind = FlagKind.Dispute,
    severity = 2,
    details: Record<string, unknown> | null = null,
  ): Promise<ModerationFlag> {
    submission.status = SubmissionStatus.UnderReview;
    submission.flagReason = reason;
    await manager.save(submission);
    const flag = await manager.save(
      manager.create(ModerationFlag, { submissionId: submission.id, subjectUserId: submission.userId, reason, status: FlagStatus.Open, kind, severity, details }),
    );
    await this.audit?.record(
      { action: 'submission.flagged', entityType: 'submission', entityId: submission.id, summary: `Submission #${submission.id} sent to moderators (${kind}): ${reason}`, details: { flagId: flag.id, kind, severity, ...details } },
      manager,
    );
    return flag;
  }
}
