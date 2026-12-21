import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import type { SessionUser } from '../auth/session-user.js';
import { maskedCustomerLabel } from '../common/engagement-rules.js';
import { businessRules } from '../common/rules.config.js';
import { levelFor } from '../common/trust-levels.js';
import { TrustService } from '../common/trust.service.js';
import { FlagKind, FlagStatus, ModerationFlag, PriceSubmission, SubmissionStatus } from '../entities/community.entities.js';
import { Concern, ConcernMessage, ConcernStatus, ReportStatus, Review, ReviewReport } from '../entities/engagement.entities.js';
import { Appeal, AppealStatus, type CaseKind, MatchCandidate, ModerationAction } from '../entities/governance.entities.js';
import { ObservationSource } from '../entities/price-observation.entity.js';
import { User } from '../entities/user.entity.js';
import { MatchingService } from '../matching/matching.service.js';
import { NotificationService } from '../notification/notification.service.js';
import { SubmissionOutcomeService } from '../submission/submission-outcome.service.js';
import { submissionViewRelations, toSubmissionView } from '../submission/submission.view.js';
import type { DecideCaseDto } from './dto/moderation.dto.js';

const HOUR_MS = 60 * 60 * 1000;
const SUBMISSION_KINDS: CaseKind[] = ['price_outlier', 'dispute', 'anomaly'];

/** Which decisions each kind of case accepts. */
export const DECISIONS_BY_KIND: Record<CaseKind, Array<{ value: DecideCaseDto['decision']; label: string; tone: 'default' | 'destructive' | 'outline' }>> = {
  price_outlier: [{ value: 'approve', label: 'Approve price', tone: 'default' }, { value: 'reject', label: 'Reject price', tone: 'destructive' }],
  dispute: [{ value: 'approve', label: 'Approve price', tone: 'default' }, { value: 'reject', label: 'Reject price', tone: 'destructive' }],
  anomaly: [{ value: 'approve', label: 'Approve price', tone: 'default' }, { value: 'reject', label: 'Reject price', tone: 'destructive' }],
  burst: [{ value: 'confirm', label: 'Confirm manipulation', tone: 'destructive' }, { value: 'dismiss', label: 'Dismiss', tone: 'outline' }],
  collusion: [{ value: 'confirm', label: 'Confirm collusion', tone: 'destructive' }, { value: 'dismiss', label: 'Dismiss', tone: 'outline' }],
  match: [{ value: 'link', label: 'Link to product', tone: 'default' }, { value: 'new_product', label: 'New product', tone: 'outline' }, { value: 'reject', label: 'Reject listing', tone: 'destructive' }],
  review_report: [{ value: 'keep', label: 'Keep review', tone: 'outline' }, { value: 'remove', label: 'Remove review', tone: 'destructive' }],
  concern: [{ value: 'resolve', label: 'Resolve concern', tone: 'default' }],
};

export const KIND_LABELS: Record<CaseKind, string> = {
  price_outlier: 'Price far from median',
  dispute: 'Disputed price',
  anomaly: 'Statistical outlier',
  burst: 'Submission burst',
  collusion: 'Mutual confirmations',
  match: 'Unclear product match',
  review_report: 'Reported review',
  concern: 'Escalated concern',
};

/**
 * P6 – one moderation console for every kind of case:
 *   flagged prices (C4 / P3), disputed verifications (C5), suspicious accounts (P3),
 *   unclear product matches (P1), reported reviews (C8) and escalated concerns (C7).
 * The queue sorts by severity (4 → 1), then by age (oldest first). Every decision
 * needs a reason, updates the related record, adjusts the contributor's trust where it
 * applies, is saved as a ModerationAction, written to the audit log and can be appealed.
 */
@Injectable()
export class ModerationService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly outcome: SubmissionOutcomeService,
    private readonly trust: TrustService,
    private readonly matching: MatchingService,
    @Optional() private readonly notifications?: NotificationService,
    @Optional() private readonly audit?: AuditService,
  ) {}

  /** The unified queue. */
  async queue(kind?: CaseKind) {
    const now = Date.now();
    const cases: Array<Record<string, any>> = [];

    // 1. moderation_flags: prices, accounts, matches
    const flags = await this.dataSource.getRepository(ModerationFlag).find({
      where: { status: FlagStatus.Open },
      relations: { submission: submissionViewRelations },
      order: { createdAt: 'ASC' },
    });
    const userIds = flags.flatMap((f) => [f.subjectUserId, f.relatedUserId]).filter((id): id is number => id !== null);
    const users = userIds.length ? await this.dataSource.getRepository(User).findBy({ id: In(userIds) }) : [];
    const person = (id: number | null) => {
      const u = users.find((x) => x.id === id);
      return u ? { id: u.id, name: u.name, trustScore: u.trustScore, level: levelFor(u.trustScore).level } : null;
    };
    const matchIds = flags.map((f) => f.matchCandidateId).filter((id): id is number => id !== null);
    const matches = matchIds.length ? await this.matching.list() : [];

    for (const flag of flags) {
      const base = {
        key: `${flag.kind}:${flag.id}`,
        kind: flag.kind as CaseKind,
        kindLabel: KIND_LABELS[flag.kind as CaseKind],
        caseId: flag.id,
        severity: flag.severity,
        createdAt: flag.createdAt,
        ageHours: Math.round((now - flag.createdAt.getTime()) / HOUR_MS),
        reason: flag.reason,
        details: flag.details,
        decisions: DECISIONS_BY_KIND[flag.kind as CaseKind],
      };
      if (flag.submission) {
        const view = toSubmissionView(flag.submission);
        cases.push({ ...base, title: `${view.productName} – ৳${view.price}`, subject: person(flag.subjectUserId) ?? view.submittedBy, submission: view });
      } else if (flag.kind === FlagKind.Match) {
        const match = matches.find((m) => m.id === flag.matchCandidateId) ?? null;
        cases.push({ ...base, title: match ? `"${match.title}" → ${match.suggested?.title ?? '?'}` : 'Product match', subject: null, match });
      } else {
        // Evidence for the moderator: the accounts' latest submissions.
        const accountIds = [flag.subjectUserId, flag.relatedUserId].filter((id): id is number => id !== null);
        const recent = accountIds.length
          ? await this.dataSource.getRepository(PriceSubmission).find({ where: { userId: In(accountIds) }, relations: { listing: { variant: { product: true }, store: true } }, order: { createdAt: 'DESC' }, take: 12 })
          : [];
        cases.push({
          ...base,
          title: flag.kind === FlagKind.Collusion ? 'Accounts confirming each other' : 'Too many submissions in one hour',
          subject: person(flag.subjectUserId),
          related: person(flag.relatedUserId),
          recentSubmissions: recent.map((r) => ({ id: r.id, userId: r.userId, product: r.listing?.variant?.product?.name, store: r.listing?.store?.name, price: r.price, status: r.status, createdAt: r.createdAt })),
        });
      }
    }

    // 2. reported reviews
    const reports = await this.dataSource.getRepository(ReviewReport).find({
      where: { status: ReportStatus.Open },
      relations: { review: { user: true, product: true }, reporter: true },
      order: { createdAt: 'ASC' },
    });
    for (const report of reports) {
      cases.push({
        key: `review_report:${report.id}`,
        kind: 'review_report',
        kindLabel: KIND_LABELS.review_report,
        caseId: report.id,
        severity: 1,
        createdAt: report.createdAt,
        ageHours: Math.round((now - report.createdAt.getTime()) / HOUR_MS),
        reason: report.reason,
        title: `Review of ${report.review.product.name}`,
        subject: { id: report.review.user.id, name: report.review.user.name },
        review: { id: report.review.id, rating: report.review.rating, comment: report.review.comment, reportedBy: report.reporter.name },
        decisions: DECISIONS_BY_KIND.review_report,
      });
    }

    // 3. escalated concerns (no brand reply in 5 days)
    const concerns = await this.dataSource.getRepository(Concern).find({ where: { status: ConcernStatus.Escalated }, relations: { product: { brand: true }, user: true }, order: { createdAt: 'ASC' } });
    for (const concern of concerns) {
      const since = concern.escalatedAt ?? concern.createdAt;
      cases.push({
        key: `concern:${concern.id}`,
        kind: 'concern',
        kindLabel: KIND_LABELS.concern,
        caseId: concern.id,
        severity: 2,
        createdAt: since,
        ageHours: Math.round((now - since.getTime()) / HOUR_MS),
        reason: `${concern.product.brand.name} did not reply within ${businessRules.escalationDays} days.`,
        title: `${concern.type} – ${concern.product.name}`,
        subject: { id: concern.user.id, name: `${concern.user.name} (${maskedCustomerLabel(concern.id)})` },
        concern: { id: concern.id, type: concern.type, message: concern.message, brand: concern.product.brand.name },
        decisions: DECISIONS_BY_KIND.concern,
      });
    }

    const filtered = kind ? cases.filter((c) => c.kind === kind) : cases;
    // Severity first (critical on top), then the oldest case first.
    return filtered.sort((a, b) => b.severity - a.severity || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  }

  async summary(moderator?: SessionUser) {
    const cases = await this.queue();
    const byKind: Record<string, number> = {};
    for (const c of cases) byKind[c.kind] = (byKind[c.kind] ?? 0) + 1;
    const openAppeals = await this.dataSource.getRepository(Appeal).find({ where: { status: AppealStatus.Open }, relations: { action: true } });
    return {
      open: cases.length,
      byKind,
      appeals: openAppeals.length,
      appealsYouCanDecide: moderator ? openAppeals.filter((a) => a.action.moderatorId !== moderator.id).length : openAppeals.length,
    };
  }

  /** One decision on one case. Everything happens in one transaction. */
  async decide(moderator: SessionUser, kind: CaseKind, caseId: number, dto: DecideCaseDto) {
    const reason = dto.reason.trim();
    if (reason.length < businessRules.minReasonLength) throw new BadRequestException(`Give a reason of at least ${businessRules.minReasonLength} characters.`);
    const allowed = DECISIONS_BY_KIND[kind]?.map((d) => d.value) ?? [];
    if (!allowed.includes(dto.decision)) throw new BadRequestException(`"${dto.decision}" is not a decision for a ${KIND_LABELS[kind] ?? kind} case (use ${allowed.join(', ')}).`);

    const notices: Array<{ userId: number; title: string; body: string }> = [];
    const result = await this.dataSource.transaction(async (manager) => {
      if (kind === 'review_report') return this.decideReviewReport(manager, moderator, caseId, dto.decision as 'keep' | 'remove', reason, notices);
      if (kind === 'concern') return this.decideConcern(manager, moderator, caseId, reason, notices);
      return this.decideFlag(manager, moderator, kind, caseId, dto, reason, notices);
    });
    for (const n of notices) await this.notifications?.notify(n.userId, 'moderation', n.title, n.body);
    return { success: true, ...result };
  }

  // ---------- flags (prices, accounts, matches) ----------

  private async decideFlag(manager: EntityManager, moderator: SessionUser, kind: CaseKind, flagId: number, dto: DecideCaseDto, reason: string, notices: Array<{ userId: number; title: string; body: string }>) {
    const flag = await manager.findOneBy(ModerationFlag, { id: flagId });
    if (!flag || flag.kind !== kind) throw new NotFoundException('Case not found.');
    if (flag.status !== FlagStatus.Open) throw new BadRequestException('This case is already resolved.');

    let message: string;
    let subjectUserId: number | null = null;
    let trustDelta: number | null = null;
    let appealable = false;
    let targetLabel: string;
    const actions: ModerationAction[] = [];

    if (SUBMISSION_KINDS.includes(kind)) {
      const submission = await manager.findOneByOrFail(PriceSubmission, { id: flag.submissionId! });
      if (submission.status !== SubmissionStatus.UnderReview) throw new BadRequestException(`Submission is ${submission.status}, not under review.`);
      subjectUserId = submission.userId;
      targetLabel = `price submission #${submission.id}`;
      if (dto.decision === 'approve') {
        await this.outcome.markVerified(manager, submission, ObservationSource.Moderator, moderator);
        trustDelta = businessRules.trustRewardVerified;
        message = `Submission #${submission.id} approved and added to the price history.`;
      } else {
        await this.outcome.markRejected(manager, submission, moderator);
        trustDelta = -businessRules.trustPenaltyRejected;
        appealable = true;
        message = `Submission #${submission.id} rejected.`;
        notices.push({ userId: submission.userId, title: `Your price #${submission.id} was rejected`, body: `Moderator's reason: ${reason}. You can appeal within ${businessRules.appealWindowDays} days from "My decisions".` });
      }
      // Any other open flag on the same submission is settled by this decision too.
      await manager.update(ModerationFlag, { submissionId: submission.id, status: FlagStatus.Open }, { status: FlagStatus.Resolved, resolution: dto.decision === 'approve' ? 'approved' : 'rejected', resolvedById: moderator.id, resolutionNote: reason, resolvedAt: new Date() });
    } else if (kind === 'burst' || kind === 'collusion') {
      targetLabel = kind === 'burst' ? `account #${flag.subjectUserId} (submission burst)` : `accounts #${flag.subjectUserId} and #${flag.relatedUserId}`;
      const accounts = [flag.subjectUserId, flag.relatedUserId].filter((id): id is number => id !== null);
      if (dto.decision === 'confirm') {
        for (const userId of accounts) {
          await this.trust.adjust(manager, userId, -businessRules.trustPenaltyManipulation, `Manipulation confirmed (${kind}, case #${flag.id})`);
          notices.push({ userId, title: 'A moderator confirmed suspicious activity on your account', body: `Reason: ${reason}. Your trust score was reduced by ${businessRules.trustPenaltyManipulation}. You can appeal within ${businessRules.appealWindowDays} days.` });
        }
        message = `Manipulation confirmed: ${accounts.length} account(s) lost ${businessRules.trustPenaltyManipulation} trust.`;
      } else {
        message = 'Flag dismissed: no action against the account(s).';
      }
      // One action per account so each person can appeal their own penalty.
      for (const userId of accounts.slice(1)) {
        actions.push(manager.create(ModerationAction, { moderatorId: moderator.id, caseKind: kind, caseId: flag.id, decision: dto.decision, reason, subjectUserId: userId, targetLabel: `account #${userId} (${kind})`, trustDelta: dto.decision === 'confirm' ? -businessRules.trustPenaltyManipulation : null, appealable: dto.decision === 'confirm' }));
      }
      subjectUserId = accounts[0] ?? null;
      trustDelta = dto.decision === 'confirm' ? -businessRules.trustPenaltyManipulation : null;
      appealable = dto.decision === 'confirm';
    } else if (kind === 'match') {
      const decision = dto.decision === 'link' || dto.decision === 'new_product' || dto.decision === 'reject' ? dto.decision : null;
      if (!decision) throw new BadRequestException('Use link, new_product or reject.');
      message = await this.matching.resolve(manager, moderator, flag.matchCandidateId!, decision, dto.variantId);
      const candidate = await manager.findOneBy(MatchCandidate, { id: flag.matchCandidateId! });
      targetLabel = `listing "${candidate?.rawTitle ?? flag.matchCandidateId}"`;
    } else {
      throw new BadRequestException('Unknown case kind.');
    }

    flag.status = FlagStatus.Resolved;
    flag.resolution = ['approve', 'link', 'new_product', 'dismiss'].includes(dto.decision) ? 'approved' : 'rejected';
    flag.resolvedById = moderator.id;
    flag.resolutionNote = reason;
    flag.resolvedAt = new Date();
    await manager.save(flag);

    const action = manager.create(ModerationAction, { moderatorId: moderator.id, caseKind: kind, caseId: flag.id, decision: dto.decision, reason, subjectUserId, targetLabel, trustDelta, appealable });
    await manager.save([action, ...actions]);
    await this.record(manager, moderator, action, message);
    return { message, actionId: action.id };
  }

  // ---------- reported reviews ----------

  private async decideReviewReport(manager: EntityManager, moderator: SessionUser, reportId: number, decision: 'keep' | 'remove', reason: string, notices: Array<{ userId: number; title: string; body: string }>) {
    const report = await manager.findOne(ReviewReport, { where: { id: reportId }, relations: { review: true } });
    if (!report) throw new NotFoundException('Case not found.');
    if (report.status !== ReportStatus.Open) throw new BadRequestException('This report is already resolved.');
    const resolved = { resolvedById: moderator.id, resolvedAt: new Date() };
    if (decision === 'remove') {
      await manager.update(Review, { id: report.reviewId }, { hidden: true });
      await manager.update(ReviewReport, { reviewId: report.reviewId, status: ReportStatus.Open }, { status: ReportStatus.Removed, ...resolved });
      notices.push({ userId: report.review.userId, title: 'Your review was removed', body: `Moderator's reason: ${reason}. You can appeal within ${businessRules.appealWindowDays} days from "My decisions".` });
    } else {
      await manager.update(ReviewReport, { id: report.id }, { status: ReportStatus.Kept, ...resolved });
    }
    const action = await manager.save(
      manager.create(ModerationAction, { moderatorId: moderator.id, caseKind: 'review_report', caseId: report.id, decision, reason, subjectUserId: report.review.userId, targetLabel: `review #${report.reviewId}`, trustDelta: null, appealable: decision === 'remove' }),
    );
    const message = decision === 'remove' ? `Review #${report.reviewId} hidden.` : 'Report dismissed; the review stays.';
    await this.record(manager, moderator, action, message);
    return { message, actionId: action.id };
  }

  // ---------- escalated concerns ----------

  private async decideConcern(manager: EntityManager, moderator: SessionUser, concernId: number, reason: string, notices: Array<{ userId: number; title: string; body: string }>) {
    const concern = await manager.findOneBy(Concern, { id: concernId });
    if (!concern) throw new NotFoundException('Case not found.');
    if (concern.status !== ConcernStatus.Escalated) throw new BadRequestException(`This concern is ${concern.status}, not escalated.`);
    concern.status = ConcernStatus.Resolved;
    concern.resolvedAt = new Date();
    await manager.save(concern);
    await manager.save(manager.create(ConcernMessage, { concernId, authorId: moderator.id, authorLabel: 'BrandTruth Moderator', body: reason }));
    notices.push({ userId: concern.userId, title: `Concern #${concern.id} resolved by a moderator`, body: reason });
    const action = await manager.save(
      manager.create(ModerationAction, { moderatorId: moderator.id, caseKind: 'concern', caseId: concern.id, decision: 'resolve', reason, subjectUserId: concern.userId, targetLabel: `concern #${concern.id}`, trustDelta: null, appealable: false }),
    );
    const message = `Concern #${concern.id} resolved.`;
    await this.record(manager, moderator, action, message);
    return { message, actionId: action.id };
  }

  /** Recent decisions, for the console's "Action log" tab. */
  async recentActions(limit = 50) {
    const rows = await this.dataSource.getRepository(ModerationAction).find({ relations: { moderator: true }, order: { id: 'DESC' }, take: limit });
    return rows.map((a) => ({ id: a.id, at: a.createdAt, moderator: a.moderator.name, kind: a.caseKind, kindLabel: KIND_LABELS[a.caseKind] ?? a.caseKind, decision: a.decision, reason: a.reason, target: a.targetLabel, trustDelta: a.trustDelta }));
  }

  private record(manager: EntityManager, moderator: SessionUser, action: ModerationAction, message: string) {
    return this.audit?.record(
      {
        action: 'moderation.decided',
        entityType: action.caseKind,
        entityId: action.caseId,
        actor: { id: moderator.id, role: moderator.role },
        summary: `${moderator.name}: ${action.decision} on ${action.targetLabel}. ${message} Reason: ${action.reason}`,
        details: { actionId: action.id, decision: action.decision, reason: action.reason, subjectUserId: action.subjectUserId, trustDelta: action.trustDelta },
      },
      manager,
    );
  }
}
