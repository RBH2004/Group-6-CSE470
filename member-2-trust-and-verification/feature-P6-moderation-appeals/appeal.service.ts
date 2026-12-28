import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import type { SessionUser } from '../auth/session-user.js';
import { businessRules } from '../common/rules.config.js';
import { TrustService } from '../common/trust.service.js';
import { ModerationFlag, PriceSubmission, SubmissionStatus } from '../entities/community.entities.js';
import { Review, ReviewReport } from '../entities/engagement.entities.js';
import { Appeal, AppealStatus, ModerationAction } from '../entities/governance.entities.js';
import { ObservationSource } from '../entities/price-observation.entity.js';
import { NotificationService } from '../notification/notification.service.js';
import { SubmissionOutcomeService } from '../submission/submission-outcome.service.js';
import type { CreateAppealDto, DecideAppealDto } from './dto/moderation.dto.js';
import { KIND_LABELS } from './moderation.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * P6 – appeals. A contributor can appeal a decision against them (a rejected price, a removed
 * review, a manipulation penalty) once, within 14 days. A DIFFERENT moderator decides it:
 *   uphold    -> nothing changes
 *   overturn  -> the record is restored and the trust change is reversed
 */
@Injectable()
export class AppealService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly outcome: SubmissionOutcomeService,
    private readonly trust: TrustService,
    @Optional() private readonly notifications?: NotificationService,
    @Optional() private readonly audit?: AuditService,
  ) {}

  /** "My decisions": every moderator action that affected me, and whether I can still appeal it. */
  async myDecisions(user: SessionUser) {
    const actions = await this.dataSource.getRepository(ModerationAction).find({ where: { subjectUserId: user.id }, order: { id: 'DESC' }, take: 100 });
    const appeals = actions.length ? await this.dataSource.getRepository(Appeal).findBy({ actionId: In(actions.map((a) => a.id)) }) : [];
    return actions.map((a) => {
      const appeal = appeals.find((x) => x.actionId === a.id) ?? null;
      const deadline = new Date(a.createdAt.getTime() + businessRules.appealWindowDays * DAY_MS);
      return {
        id: a.id,
        at: a.createdAt,
        kind: a.caseKind,
        kindLabel: KIND_LABELS[a.caseKind] ?? a.caseKind,
        decision: a.decision,
        reason: a.reason,
        target: a.targetLabel,
        trustDelta: a.trustDelta,
        appealable: a.appealable,
        appealDeadline: a.appealable ? deadline : null,
        canAppeal: a.appealable && !appeal && Date.now() <= deadline.getTime(),
        appeal: appeal ? { id: appeal.id, status: appeal.status, reason: appeal.reason, decisionReason: appeal.decisionReason, decidedAt: appeal.decidedAt } : null,
      };
    });
  }

  async create(user: SessionUser, actionId: number, dto: CreateAppealDto) {
    const action = await this.dataSource.getRepository(ModerationAction).findOneBy({ id: actionId });
    if (!action || action.subjectUserId !== user.id) throw new NotFoundException('Decision not found.');
    if (!action.appealable) throw new BadRequestException('This decision cannot be appealed.');
    if (Date.now() - action.createdAt.getTime() > businessRules.appealWindowDays * DAY_MS) {
      throw new BadRequestException(`Appeals must be made within ${businessRules.appealWindowDays} days of the decision.`);
    }
    if (await this.dataSource.getRepository(Appeal).existsBy({ actionId })) throw new ConflictException('You already appealed this decision.');
    return this.dataSource.transaction(async (manager) => {
      const appeal = await manager.save(manager.create(Appeal, { actionId, appellantId: user.id, reason: dto.reason.trim() }));
      await this.audit?.record(
        { action: 'appeal.created', entityType: 'appeal', entityId: appeal.id, actor: { id: user.id, role: user.role }, summary: `${user.name} appealed decision #${actionId} (${action.targetLabel}).`, details: { actionId, reason: appeal.reason } },
        manager,
      );
      return { success: true, appeal: { id: appeal.id, status: appeal.status }, message: 'Appeal sent. A different moderator will review it.' };
    });
  }

  /** Open appeals for the console. The moderator who made the decision sees them but cannot decide them. */
  async openAppeals(moderator: SessionUser) {
    const rows = await this.dataSource.getRepository(Appeal).find({ where: { status: AppealStatus.Open }, relations: { action: { moderator: true }, appellant: true }, order: { createdAt: 'ASC' } });
    return rows.map((appeal) => ({
      id: appeal.id,
      at: appeal.createdAt,
      reason: appeal.reason,
      appellant: { id: appeal.appellant.id, name: appeal.appellant.name },
      action: {
        id: appeal.action.id,
        kindLabel: KIND_LABELS[appeal.action.caseKind] ?? appeal.action.caseKind,
        decision: appeal.action.decision,
        reason: appeal.action.reason,
        target: appeal.action.targetLabel,
        moderator: appeal.action.moderator.name,
        at: appeal.action.createdAt,
        trustDelta: appeal.action.trustDelta,
      },
      canDecide: appeal.action.moderatorId !== moderator.id,
    }));
  }

  async decide(moderator: SessionUser, appealId: number, dto: DecideAppealDto) {
    const notices: Array<{ userId: number; title: string; body: string }> = [];
    const result = await this.dataSource.transaction(async (manager) => {
      const appeal = await manager.findOne(Appeal, { where: { id: appealId }, relations: { action: true } });
      if (!appeal) throw new NotFoundException('Appeal not found.');
      if (appeal.status !== AppealStatus.Open) throw new BadRequestException('This appeal is already decided.');
      if (appeal.action.moderatorId === moderator.id) throw new ForbiddenException('An appeal must be decided by a different moderator from the one who made the decision.');
      const action = appeal.action;
      let effect = 'The original decision stands.';

      if (dto.outcome === 'overturn') effect = await this.reverse(manager, moderator, action);

      appeal.status = dto.outcome === 'overturn' ? AppealStatus.Overturned : AppealStatus.Upheld;
      appeal.decidedById = moderator.id;
      appeal.decisionReason = dto.reason.trim();
      appeal.decidedAt = new Date();
      await manager.save(appeal);
      await manager.save(
        manager.create(ModerationAction, {
          moderatorId: moderator.id,
          caseKind: action.caseKind,
          caseId: action.caseId,
          decision: dto.outcome === 'overturn' ? 'overturned' : 'upheld',
          reason: dto.reason.trim(),
          subjectUserId: action.subjectUserId,
          targetLabel: `appeal of ${action.targetLabel}`,
          trustDelta: null,
          appealable: false,
        }),
      );
      await this.audit?.record(
        { action: 'appeal.decided', entityType: 'appeal', entityId: appeal.id, actor: { id: moderator.id, role: moderator.role }, summary: `Appeal #${appeal.id} ${appeal.status.toLowerCase()} by ${moderator.name}: ${effect} Reason: ${appeal.decisionReason}`, details: { actionId: action.id, outcome: dto.outcome } },
        manager,
      );
      notices.push({ userId: appeal.appellantId, title: `Your appeal was ${appeal.status.toLowerCase()}`, body: `${effect} Moderator's reason: ${appeal.decisionReason}` });
      return { success: true, status: appeal.status, message: `Appeal ${appeal.status.toLowerCase()}. ${effect}` };
    });
    for (const n of notices) await this.notifications?.notify(n.userId, 'moderation', n.title, n.body);
    return result;
  }

  /** Undo a decision: restore the record and give the trust back. */
  private async reverse(manager: import('typeorm').EntityManager, moderator: SessionUser, action: ModerationAction): Promise<string> {
    if (['price_outlier', 'dispute', 'anomaly'].includes(action.caseKind) && action.decision === 'reject') {
      const flag = await manager.findOneByOrFail(ModerationFlag, { id: action.caseId });
      const submission = await manager.findOneByOrFail(PriceSubmission, { id: flag.submissionId! });
      if (submission.status !== SubmissionStatus.Rejected) throw new BadRequestException(`Submission #${submission.id} is ${submission.status}; nothing to restore.`);
      await this.outcome.markVerified(manager, submission, ObservationSource.Moderator, moderator); // +0.2 for a verified price
      await this.trust.adjust(manager, submission.userId, businessRules.trustRestoreOnAppeal, `Appeal upheld for submission #${submission.id}: rejection penalty returned`, submission.id);
      return `Submission #${submission.id} is now Verified and the rejection penalty was returned.`;
    }
    if (action.caseKind === 'review_report' && action.decision === 'remove') {
      const report = await manager.findOneByOrFail(ReviewReport, { id: action.caseId });
      await manager.update(Review, { id: report.reviewId }, { hidden: false });
      return `Review #${report.reviewId} is visible again.`;
    }
    if ((action.caseKind === 'burst' || action.caseKind === 'collusion') && action.decision === 'confirm' && action.subjectUserId) {
      await this.trust.adjust(manager, action.subjectUserId, businessRules.trustPenaltyManipulation, `Appeal upheld: manipulation penalty (case #${action.caseId}) returned`);
      return `The ${businessRules.trustPenaltyManipulation} trust penalty was returned.`;
    }
    throw new BadRequestException('This decision cannot be reversed.');
  }
}
