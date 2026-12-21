import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { AnomalyService } from '../anomaly/anomaly.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { SessionUser } from '../auth/session-user.js';
import { levelFor } from '../common/trust-levels.js';
import { decideOutcome, summarizeVotes } from '../common/community-rules.js';
import { businessRules } from '../common/rules.config.js';
import { FlagKind, PriceSubmission, SubmissionStatus, VerificationVote, VoteDecision } from '../entities/community.entities.js';
import { ObservationSource } from '../entities/price-observation.entity.js';
import { User } from '../entities/user.entity.js';
import { SubmissionOutcomeService } from '../submission/submission-outcome.service.js';
import { submissionViewRelations, toSubmissionView } from '../submission/submission.view.js';

/** C5 – Community price verification with trust-weighted votes. */
@Injectable()
export class VerificationService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(PriceSubmission) private readonly submissions: Repository<PriceSubmission>,
    @InjectRepository(VerificationVote) private readonly votes: Repository<VerificationVote>,
    private readonly outcome: SubmissionOutcomeService,
    @Optional() private readonly anomaly?: AnomalyService,
    @Optional() private readonly audit?: AuditService,
  ) {}

  /** Pending submissions, newest first, with what the current user may do with each. */
  async feed(viewer?: SessionUser) {
    const pending = await this.submissions.find({
      where: { status: SubmissionStatus.Pending },
      relations: submissionViewRelations,
      order: { createdAt: 'DESC' },
      take: 50,
    });

    const myVotes = viewer && pending.length
      ? await this.votes.findBy({ voterId: viewer.id, submissionId: In(pending.map((s) => s.id)) })
      : [];
    const myVoteBySubmission = new Map(myVotes.map((vote) => [vote.submissionId, vote.decision]));

    return pending.map((submission) => {
      const isOwn = viewer?.id === submission.userId;
      const myVote = myVoteBySubmission.get(submission.id) ?? null;
      return {
        ...toSubmissionView(submission),
        summary: {
          confirmScore: submission.confirmScore,
          disputeCount: submission.disputeCount,
          threshold: businessRules.verificationThreshold,
          disputesForModeration: businessRules.disputesForModeration,
        },
        // P4: customers see the submitter's reputation level, not just a number.
        submitterLevel: submission.user ? levelFor(submission.user.trustScore).level : null,
        isOwn,
        myVote,
        canVote: Boolean(viewer) && !isOwn && !myVote,
      };
    });
  }

  /**
   * Records one vote and re-evaluates the submission, all in one transaction:
   *   1. submission must exist and still be Pending
   *   2. no voting on your own submission
   *   3. one vote per user (also enforced by a unique index)
   *   4. vote weight = voter's current trust score
   *   5. recompute totals from all votes -> Verified / UnderReview / still Pending
   */
  async castVote(voter: SessionUser, submissionId: number, decision: VoteDecision) {
    const response = await this.dataSource.transaction(async (manager) => {
      const submission = await manager.findOneBy(PriceSubmission, { id: submissionId });
      if (!submission) throw new NotFoundException('Submission not found.');
      if (submission.status !== SubmissionStatus.Pending) {
        throw new BadRequestException(`Voting is closed: this submission is ${submission.status}.`);
      }
      if (submission.userId === voter.id) {
        throw new ForbiddenException('You cannot vote on your own submission.');
      }
      if (await manager.existsBy(VerificationVote, { submissionId, voterId: voter.id })) {
        throw new ConflictException('You have already voted on this submission.');
      }

      const { trustScore } = await manager.findOneByOrFail(User, { id: voter.id });
      await manager.save(manager.create(VerificationVote, { submissionId, voterId: voter.id, decision, weight: trustScore }));
      await this.audit?.record(
        { action: 'vote.cast', entityType: 'submission', entityId: submissionId, actor: { id: voter.id, role: voter.role }, summary: `${voter.name} voted "${decision}" with weight ${trustScore.toFixed(2)}.`, details: { decision, weight: trustScore } },
        manager,
      );

      const allVotes = await manager.findBy(VerificationVote, { submissionId });
      const summary = summarizeVotes(allVotes);
      submission.confirmScore = summary.confirmScore;
      submission.disputeCount = summary.disputeCount;

      const result = decideOutcome(summary);
      if (result === 'verified') {
        await this.outcome.markVerified(manager, submission, ObservationSource.Community);
      } else if (result === 'moderation') {
        await this.outcome.sendToModeration(manager, submission, `Disputed by ${summary.disputeCount} community members.`, FlagKind.Dispute, 2, { disputeCount: summary.disputeCount, confirmScore: summary.confirmScore });
      } else {
        await manager.save(submission);
      }

      return {
        success: true,
        status: submission.status,
        yourWeight: trustScore,
        confirmScore: summary.confirmScore,
        disputeCount: summary.disputeCount,
        threshold: businessRules.verificationThreshold,
        thresholdReached: summary.confirmScore >= businessRules.verificationThreshold,
        message: this.describe(result, decision, trustScore),
      };
    });
    // P3: a confirm may complete a pair of accounts that keep confirming each other.
    if (decision === VoteDecision.Confirm) await this.anomaly?.checkCollusion(voter.id);
    return response;
  }

  private describe(result: 'verified' | 'moderation' | 'pending', decision: VoteDecision, weight: number): string {
    const recorded = `Your ${decision} vote counted with weight ${weight.toFixed(2)}.`;
    if (result === 'verified') return `${recorded} The price is now Verified and added to the price history.`;
    if (result === 'moderation') return `${recorded} Two disputes reached: the submission was sent to moderators.`;
    return `${recorded} The submission is still Pending.`;
  }
}
