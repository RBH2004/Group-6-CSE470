import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, IsNull } from 'typeorm';
import { businessRules } from '../common/rules.config.js';
import { badgesFor, levelFor, sourceScore, type ContributorStats } from '../common/trust-levels.js';
import { Store } from '../entities/catalog.entities.js';
import { PriceSubmission, SubmissionStatus, TrustScoreEvent, VerificationVote, VoteDecision } from '../entities/community.entities.js';
import { PriceObservation } from '../entities/price-observation.entity.js';
import { User, UserRole } from '../entities/user.entity.js';

/**
 * P4 – contributor & source trust: reputation levels, badges, trust history,
 * a public leaderboard and a reliability score for every store (data source).
 * The score itself is changed only by TrustService (C5/P6); this service reads it.
 */
@Injectable()
export class ReputationService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async statsFor(userId: number): Promise<ContributorStats> {
    const subs = await this.dataSource.getRepository(PriceSubmission).find({ where: { userId }, select: { id: true, status: true } });
    const votes = await this.dataSource
      .getRepository(VerificationVote)
      .createQueryBuilder('v')
      .innerJoin('v.submission', 's')
      .select('v.decision', 'decision')
      .addSelect('s.status', 'status')
      .where('v.voterId = :userId', { userId })
      .getRawMany<{ decision: VoteDecision; status: SubmissionStatus }>();
    const correctVotes = votes.filter(
      (v) => (v.decision === VoteDecision.Confirm && v.status === SubmissionStatus.Verified) || (v.decision === VoteDecision.Dispute && v.status === SubmissionStatus.Rejected),
    ).length;
    return {
      verified: subs.filter((s) => s.status === SubmissionStatus.Verified).length,
      rejected: subs.filter((s) => s.status === SubmissionStatus.Rejected).length,
      pending: subs.filter((s) => s.status === SubmissionStatus.Pending || s.status === SubmissionStatus.UnderReview).length,
      votes: votes.length,
      correctVotes,
    };
  }

  /** "My reputation" page. */
  async profile(userId: number) {
    const user = await this.dataSource.getRepository(User).findOneBy({ id: userId });
    if (!user) throw new NotFoundException('User not found.');
    const stats = await this.statsFor(userId);
    const level = levelFor(user.trustScore);
    const history = await this.dataSource.getRepository(TrustScoreEvent).find({ where: { userId }, order: { id: 'DESC' }, take: 30 });
    const span = level.nextAt === null ? null : level.nextAt - level.min;
    return {
      userId,
      name: user.name,
      trustScore: user.trustScore,
      voteWeight: user.trustScore, // C5 uses the stored score directly
      ...level,
      progressToNext: span ? Math.round(((user.trustScore - level.min) / span) * 100) : 100,
      stats,
      acceptanceRate: stats.verified + stats.rejected ? Math.round((stats.verified / (stats.verified + stats.rejected)) * 100) : null,
      badges: badgesFor(stats),
      history: history.map((h) => ({ id: h.id, at: h.createdAt, delta: h.delta, scoreAfter: h.scoreAfter, reason: h.reason })),
      rules: this.rules(),
    };
  }

  /** Public: top contributors by trust score (customers only, names shortened). */
  async leaderboard(limit = 10) {
    const users = await this.dataSource.getRepository(User).find({ where: { role: UserRole.Customer, deletedAt: IsNull() }, order: { trustScore: 'DESC', id: 'ASC' }, take: limit });
    const rows = [];
    for (const u of users) {
      const stats = await this.statsFor(u.id);
      const [first, last] = u.name.split(/\s+/);
      rows.push({ userId: u.id, name: last ? `${first} ${last[0]}.` : first, trustScore: u.trustScore, level: levelFor(u.trustScore).level, verified: stats.verified, badges: badgesFor(stats).length });
    }
    return rows;
  }

  /**
   * Source (store) reliability: share of the store's prices that held up.
   *   confirmed = verified observations; rejected = never-confirmed observations + rejected submissions.
   */
  async sourceScores() {
    const obs = await this.dataSource
      .getRepository(PriceObservation)
      .createQueryBuilder('o')
      .innerJoin('o.listing', 'l')
      .select('l.storeId', 'storeId')
      .addSelect('SUM(CASE WHEN o.verified = 1 THEN 1 ELSE 0 END)', 'verified')
      .addSelect('SUM(CASE WHEN o.verified = 1 THEN 0 ELSE 1 END)', 'unverified')
      .groupBy('l.storeId')
      .getRawMany<{ storeId: number; verified: string | number; unverified: string | number }>();
    const rejected = await this.dataSource
      .getRepository(PriceSubmission)
      .createQueryBuilder('s')
      .innerJoin('s.listing', 'l')
      .select('l.storeId', 'storeId')
      .addSelect('COUNT(*)', 'n')
      .where('s.status = :st', { st: SubmissionStatus.Rejected })
      .groupBy('l.storeId')
      .getRawMany<{ storeId: number; n: string | number }>();
    const stores = await this.dataSource.getRepository(Store).find({ relations: { channel: true } });
    return stores.map((store) => {
      const o = obs.find((x) => Number(x.storeId) === store.id);
      const r = Number(rejected.find((x) => Number(x.storeId) === store.id)?.n ?? 0);
      const confirmed = Number(o?.verified ?? 0);
      const bad = Number(o?.unverified ?? 0) + r;
      return { storeId: store.id, store: store.name, channel: store.channel.name, active: store.active, confirmed, unconfirmed: bad, ...sourceScore(confirmed, bad) };
    });
  }

  async sourceScoreFor(storeId: number) {
    return (await this.sourceScores()).find((s) => s.storeId === storeId) ?? null;
  }

  rules() {
    return {
      baseline: businessRules.baselineTrust,
      min: businessRules.minTrust,
      max: businessRules.maxTrust,
      rewardVerified: businessRules.trustRewardVerified,
      penaltyRejected: businessRules.trustPenaltyRejected,
      restoreOnAppeal: businessRules.trustRestoreOnAppeal,
      penaltyManipulation: businessRules.trustPenaltyManipulation,
      levels: businessRules.trustLevels,
      formula: 'score = clamp(score + change, 0.2, 3.0); +0.2 verified, −0.3 rejected, +0.3 back if a rejection is overturned, −0.5 confirmed manipulation. New accounts start at 1.0. Your vote weight equals your score.',
      sourceFormula: 'store reliability = (confirmed + 1) / (confirmed + unconfirmed + 2); High ≥ 80 %, Medium ≥ 60 %, otherwise Low.',
    };
  }
}
