import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In, MoreThanOrEqual } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { detectBursts, findCollusionPairs, outlierSeverity, zScore } from '../common/anomaly-rules.js';
import { businessRules } from '../common/rules.config.js';
import { FlagKind, FlagStatus, ModerationFlag, PriceSubmission, SubmissionStatus, VerificationVote, VoteDecision } from '../entities/community.entities.js';
import { PriceObservation } from '../entities/price-observation.entity.js';
import { MlClient } from '../ml/ml.client.js';
import { SubmissionOutcomeService } from '../submission/submission-outcome.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface PriceCheck {
  enoughData: boolean;
  points: number;
  outlier: boolean;
  z: number | null;
  mean: number | null;
  stdDev: number | null;
  isolationScore: number | null;
  method: 'z-score' | 'isolation-forest' | null;
  engine: 'ml' | 'rules';
}

/**
 * P3 – suspicious price & manipulation detection.
 *  - Price outliers: z-score (and, in Python, an isolation forest) against 30-day verified prices.
 *  - Bursts: > 10 submissions in one hour from one account.
 *  - Collusion: two accounts confirming each other 3+ times.
 * Runs on every new submission / vote, and as an hourly scheduled scan. Every flag
 * goes to the P6 moderation queue (moderation_flags).
 */
@Injectable()
export class AnomalyService {
  private readonly logger = new Logger(AnomalyService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly outcome: SubmissionOutcomeService,
    @Optional() private readonly ml?: MlClient,
    @Optional() private readonly audit?: AuditService,
  ) {}

  /** Verified prices of one variant (all stores) in the last 30 days. */
  async verifiedHistory(variantId: number, manager: EntityManager = this.dataSource.manager, now = new Date()): Promise<number[]> {
    const since = new Date(now.getTime() - businessRules.anomalyWindowDays * DAY_MS);
    const rows = await manager
      .getRepository(PriceObservation)
      .createQueryBuilder('obs')
      .innerJoin('obs.listing', 'listing')
      .select('obs.price', 'price')
      .where('listing.variantId = :variantId', { variantId })
      .andWhere('obs.verified = :verified', { verified: true })
      .andWhere('obs.observedAt >= :since', { since })
      .getRawMany<{ price: string | number }>();
    return rows.map((r) => Number(r.price));
  }

  /** Python (z-score + isolation forest) when available, otherwise the z-score rule. */
  async checkPrice(price: number, history: number[]): Promise<PriceCheck> {
    const ml = await this.ml?.post<{ results: Array<Omit<PriceCheck, 'engine'>> }>('/api/anomaly', { items: [{ price, history }] }, 2500);
    const result = ml?.results?.[0];
    if (result && typeof result.outlier === 'boolean') {
      return { enoughData: result.enoughData, points: result.points, outlier: result.outlier, z: result.z ?? null, mean: result.mean ?? null, stdDev: result.stdDev ?? null, isolationScore: result.isolationScore ?? null, method: result.method ?? null, engine: 'ml' };
    }
    const z = zScore(price, history);
    return { enoughData: z.z !== null, points: z.points, outlier: z.outlier, z: z.z, mean: z.mean, stdDev: z.stdDev, isolationScore: null, method: z.outlier ? 'z-score' : null, engine: 'rules' };
  }

  async assessVariantPrice(variantId: number, price: number, manager?: EntityManager): Promise<PriceCheck> {
    return this.checkPrice(price, await this.verifiedHistory(variantId, manager));
  }

  describe(check: PriceCheck): string {
    const how = check.method === 'isolation-forest' ? `isolation-forest score ${check.isolationScore}` : `z-score ${check.z}`;
    return `Statistical outlier (${how}) against ${check.points} verified prices from the last ${businessRules.anomalyWindowDays} days (mean ৳${check.mean}).`;
  }

  /** > 10 submissions in any 60-minute window -> one open burst flag per account. */
  async checkBurst(userId: number, now = new Date()): Promise<ModerationFlag | null> {
    const since = new Date(now.getTime() - 2 * 60 * 60 * 1000);
    const recent = await this.dataSource.getRepository(PriceSubmission).find({ where: { userId, createdAt: MoreThanOrEqual(since) }, select: { id: true, userId: true, createdAt: true } });
    const [burst] = detectBursts(recent);
    if (!burst) return null;
    return this.raiseAccountFlag(FlagKind.Burst, userId, null, 3, `${burst.count} submissions within one hour (limit ${businessRules.burstMaxPerHour}).`, {
      count: burst.count,
      windowStart: burst.windowStart.toISOString(),
      windowEnd: burst.windowEnd.toISOString(),
    });
  }

  /** After a confirm vote: does the voter now form a collusion pair with anyone? */
  async checkCollusion(voterId: number): Promise<ModerationFlag[]> {
    const confirms = await this.confirmEdges();
    const pairs = findCollusionPairs(confirms).filter((p) => p.userA === voterId || p.userB === voterId);
    const flags: ModerationFlag[] = [];
    for (const pair of pairs) {
      const flag = await this.raiseAccountFlag(FlagKind.Collusion, pair.userA, pair.userB, 3, `Accounts #${pair.userA} and #${pair.userB} confirmed each other ${pair.total} times.`, { ...pair });
      if (flag) flags.push(flag);
    }
    return flags;
  }

  @Cron(CronExpression.EVERY_HOUR, { name: 'anomaly-scan' })
  async scheduledScan() {
    const result = await this.scan();
    if (result.outliers + result.bursts + result.collusion > 0) this.logger.log(`Anomaly scan flagged ${JSON.stringify(result)}.`);
  }

  /** Full scan: pending submissions (z-score), bursts in the last 24 h, collusion over all votes. */
  async scan(now = new Date()) {
    let outliers = 0;
    const pending = await this.dataSource.getRepository(PriceSubmission).find({
      where: { status: SubmissionStatus.Pending, createdAt: MoreThanOrEqual(new Date(now.getTime() - businessRules.anomalyWindowDays * DAY_MS)) },
      relations: { listing: true },
    });
    for (const submission of pending) {
      const check = await this.assessVariantPrice(submission.listing.variantId, submission.price);
      if (!check.outlier) continue;
      await this.dataSource.transaction((m) => this.outcome.sendToModeration(m, submission, this.describe(check), FlagKind.Anomaly, outlierSeverity(check.z), { ...check }));
      outliers += 1;
    }

    let bursts = 0;
    const lastDay = await this.dataSource.getRepository(PriceSubmission).find({ where: { createdAt: MoreThanOrEqual(new Date(now.getTime() - DAY_MS)) }, select: { id: true, userId: true, createdAt: true } });
    for (const burst of detectBursts(lastDay)) {
      const flag = await this.raiseAccountFlag(FlagKind.Burst, burst.userId, null, 3, `${burst.count} submissions within one hour (limit ${businessRules.burstMaxPerHour}).`, {
        count: burst.count,
        windowStart: burst.windowStart.toISOString(),
        windowEnd: burst.windowEnd.toISOString(),
      });
      if (flag) bursts += 1;
    }

    let collusion = 0;
    for (const pair of findCollusionPairs(await this.confirmEdges())) {
      const flag = await this.raiseAccountFlag(FlagKind.Collusion, pair.userA, pair.userB, 3, `Accounts #${pair.userA} and #${pair.userB} confirmed each other ${pair.total} times.`, { ...pair });
      if (flag) collusion += 1;
    }
    return { outliers, bursts, collusion, scannedPending: pending.length, at: now.toISOString() };
  }

  /** Every confirm vote as voter -> submission author. */
  private async confirmEdges(): Promise<Array<{ voterId: number; authorId: number }>> {
    const rows = await this.dataSource
      .getRepository(VerificationVote)
      .createQueryBuilder('v')
      .innerJoin('v.submission', 's')
      .select('v.voterId', 'voterId')
      .addSelect('s.userId', 'authorId')
      .where('v.decision = :d', { d: VoteDecision.Confirm })
      .getRawMany<{ voterId: number; authorId: number }>();
    return rows.map((r) => ({ voterId: Number(r.voterId), authorId: Number(r.authorId) }));
  }

  /**
   * One flag per account (or account pair). A pair/account that a moderator already looked at
   * is only flagged again when the evidence grew (more confirmations / a bigger burst).
   */
  private async raiseAccountFlag(kind: FlagKind, subjectUserId: number, relatedUserId: number | null, severity: number, reason: string, details: Record<string, unknown>) {
    const repo = this.dataSource.getRepository(ModerationFlag);
    const existing = await repo.find({ where: { kind, subjectUserId, ...(relatedUserId ? { relatedUserId } : {}) }, order: { id: 'DESC' } });
    const measure = (d: Record<string, unknown> | null) => Number(d?.total ?? d?.count ?? 0);
    if (existing.some((f) => f.status === FlagStatus.Open)) return null;
    if (existing.some((f) => measure(f.details) >= measure(details))) return null;
    return this.dataSource.transaction(async (m) => {
      const flag = await m.save(m.create(ModerationFlag, { kind, subjectUserId, relatedUserId, severity, reason, details, status: FlagStatus.Open }));
      await this.audit?.record({ action: 'flag.created', entityType: 'user', entityId: subjectUserId, summary: `${kind === FlagKind.Burst ? 'Burst' : 'Collusion'} flag #${flag.id}: ${reason}`, details: { flagId: flag.id, ...details } }, m);
      return flag;
    });
  }

  /** Ids of the submissions a moderator should look at for an account flag. */
  async evidenceSubmissions(flag: ModerationFlag) {
    const users = [flag.subjectUserId, flag.relatedUserId].filter((id): id is number => id !== null);
    if (users.length === 0) return [];
    return this.dataSource.getRepository(PriceSubmission).find({ where: { userId: In(users) }, order: { createdAt: 'DESC' }, take: 15, relations: { listing: { variant: { product: true }, store: true } } });
  }
}
