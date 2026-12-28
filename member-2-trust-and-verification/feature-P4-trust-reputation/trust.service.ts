import { Injectable, Optional } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { TrustScoreEvent } from '../entities/community.entities.js';
import { User } from '../entities/user.entity.js';
import { businessRules } from './rules.config.js';
import { applyDelta } from './trust-levels.js';

/**
 * C5 / P4 – contributor trust. The stored score is exactly the weight used for that
 * user's verification votes. Formula and levels are documented in trust-levels.ts.
 */
@Injectable()
export class TrustService {
  constructor(@Optional() private readonly audit?: AuditService) {}

  /**
   * Pure formula (unit-tested):
   *   newTrust = clamp(previousTrust + (accepted ? +0.2 : -0.3), 0.2, 3.0)
   */
  updateTrust(currentTrust: number, accepted: boolean): number {
    const delta = accepted ? businessRules.trustRewardVerified : -businessRules.trustPenaltyRejected;
    return applyDelta(currentTrust, delta);
  }

  /**
   * Applies the formula to a stored user and writes an audit row.
   * Takes the caller's EntityManager so it runs inside the caller's transaction.
   */
  async applyOutcome(manager: EntityManager, userId: number, accepted: boolean, reason: string, submissionId: number | null = null): Promise<number> {
    const delta = accepted ? businessRules.trustRewardVerified : -businessRules.trustPenaltyRejected;
    return this.adjust(manager, userId, delta, reason, submissionId);
  }

  /** P4/P6: any other change (appeal restored, manipulation penalty). Same clamp, same audit trail. */
  async adjust(manager: EntityManager, userId: number, delta: number, reason: string, submissionId: number | null = null): Promise<number> {
    const user = await manager.findOneByOrFail(User, { id: userId });
    const before = user.trustScore;
    const after = applyDelta(before, delta);

    user.trustScore = after;
    await manager.save(user);
    const applied = Math.round((after - before) * 100) / 100;
    await manager.save(manager.create(TrustScoreEvent, { userId, delta: applied, scoreAfter: after, reason, submissionId }));
    await this.audit?.record(
      { action: 'trust.changed', entityType: 'user', entityId: userId, summary: `Trust ${before.toFixed(2)} → ${after.toFixed(2)}: ${reason}`, details: { before, after, delta: applied, submissionId } },
      manager,
    );
    return after;
  }
}
