import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'node:crypto';
import type { Repository } from 'typeorm';
import { DemandEvent, type DemandEventType } from '../entities/intelligence.entities.js';

/** Who caused a demand signal. Only a hash of it is stored. */
export interface DemandActor {
  userId?: number | null;
  ip?: string | null;
}

/** sha256("u:<id>") for users, sha256("ip:<ip>") for guests. Lets dashboards count distinct customers anonymously. */
export function actorKey(actor: DemandActor): string {
  const raw = actor.userId ? `u:${actor.userId}` : `ip:${actor.ip ?? 'unknown'}`;
  return createHash('sha256').update(raw).digest('hex');
}

/**
 * B5 / B7 / B9 demand signals: searches, product views, watchlist adds and alert triggers.
 * Logging never breaks the customer's request: errors are only written to the log.
 */
@Injectable()
export class DemandEventService {
  private readonly logger = new Logger(DemandEventService.name);

  constructor(@InjectRepository(DemandEvent) private readonly events: Repository<DemandEvent>) {}

  async record(
    type: DemandEventType,
    actor: DemandActor,
    data: { productId?: number | null; categoryId?: number | null; regionId?: number | null; query?: string | null } = {},
  ): Promise<void> {
    try {
      await this.events.insert({
        type,
        actorKey: actorKey(actor),
        productId: data.productId ?? null,
        categoryId: data.categoryId ?? null,
        regionId: data.regionId ?? null,
        query: data.query ? data.query.slice(0, 120) : null,
        createdAt: new Date(),
      });
    } catch (error) {
      this.logger.warn(`Could not record ${type} event: ${(error as Error).message}`);
    }
  }
}
