import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { Between, DataSource, type EntityManager, type FindOptionsWhere, LessThanOrEqual, MoreThanOrEqual } from 'typeorm';
import { GENESIS_HASH, hashEntry, verifyChain } from '../common/audit-chain.js';
import { AuditLog } from '../entities/governance.entities.js';
import { User } from '../entities/user.entity.js';

export interface AuditEntryInput {
  action: string;
  entityType: string;
  entityId?: string | number | null;
  actor?: { id: number; role?: string } | null;
  summary: string;
  details?: Record<string, unknown> | null;
}

export interface AuditQuery {
  actorId?: number;
  entityType?: string;
  entityId?: string;
  action?: string;
  from?: string;
  to?: string;
  page?: number;
}

const PAGE_SIZE = 50;

/**
 * P8 – append-only audit trail. Services call record() inside their own transaction
 * (pass the EntityManager) so the log entry is saved or rolled back with the change itself.
 */
@Injectable()
export class AuditService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async record(entry: AuditEntryInput, manager?: EntityManager): Promise<AuditLog> {
    if (manager) return this.append(manager, entry);
    return this.dataSource.transaction((m) => this.append(m, entry));
  }

  private async append(manager: EntityManager, entry: AuditEntryInput): Promise<AuditLog> {
    const last = await manager.getRepository(AuditLog).find({ order: { id: 'DESC' }, take: 1 });
    // Whole seconds: MySQL DATETIME drops milliseconds, and the hash must survive a round trip.
    const createdAt = new Date(Math.floor(Date.now() / 1000) * 1000);
    const row = {
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId === undefined || entry.entityId === null ? null : String(entry.entityId),
      actorId: entry.actor?.id ?? null,
      actorRole: entry.actor?.role ?? (entry.actor ? null : 'system'),
      summary: entry.summary.slice(0, 300),
      details: entry.details ? JSON.stringify(entry.details) : null,
      createdAt,
      previousHash: last[0]?.hash ?? GENESIS_HASH,
    };
    return manager.save(manager.create(AuditLog, { ...row, hash: hashEntry(row) }));
  }

  /** Admin log viewer: filter by user, entity and date (all optional), newest first. */
  async list(query: AuditQuery) {
    const where: FindOptionsWhere<AuditLog> = {};
    if (query.actorId) where.actorId = query.actorId;
    if (query.entityType) where.entityType = query.entityType;
    if (query.entityId) where.entityId = query.entityId;
    if (query.action) where.action = query.action;
    const from = query.from ? new Date(`${query.from}T00:00:00`) : null;
    const to = query.to ? new Date(`${query.to}T23:59:59`) : null;
    if (from && to) where.createdAt = Between(from, to);
    else if (from) where.createdAt = MoreThanOrEqual(from);
    else if (to) where.createdAt = LessThanOrEqual(to);

    const page = Math.max(1, query.page ?? 1);
    const [rows, total] = await this.dataSource.getRepository(AuditLog).findAndCount({
      where,
      order: { id: 'DESC' },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    });
    const actorIds = [...new Set(rows.map((r) => r.actorId).filter((id): id is number => id !== null))];
    const actors = actorIds.length ? await this.dataSource.getRepository(User).findBy(actorIds.map((id) => ({ id }))) : [];
    const nameOf = new Map(actors.map((a) => [a.id, a.name]));
    return {
      page,
      pageSize: PAGE_SIZE,
      total,
      entries: rows.map((r) => ({
        id: r.id,
        at: r.createdAt,
        action: r.action,
        entityType: r.entityType,
        entityId: r.entityId,
        actor: r.actorId ? { id: r.actorId, name: nameOf.get(r.actorId) ?? `User #${r.actorId}`, role: r.actorRole } : { id: null, name: 'System', role: 'system' },
        summary: r.summary,
        details: r.details ? JSON.parse(r.details) : null,
        hash: r.hash.slice(0, 12),
      })),
      filters: await this.filterOptions(),
    };
  }

  async forEntity(entityType: string, entityId: string | number, manager?: EntityManager) {
    const repo = (manager ?? this.dataSource.manager).getRepository(AuditLog);
    return repo.find({ where: { entityType, entityId: String(entityId) }, order: { id: 'ASC' } });
  }

  /** Re-computes every hash: shows whether any row was edited or deleted directly in the database. */
  async verify() {
    const rows = await this.dataSource.getRepository(AuditLog).find({ order: { id: 'ASC' } });
    return { ...verifyChain(rows), at: new Date().toISOString() };
  }

  private async filterOptions() {
    const rows = await this.dataSource
      .getRepository(AuditLog)
      .createQueryBuilder('a')
      .select('DISTINCT a.entityType', 'entityType')
      .getRawMany<{ entityType: string }>();
    const actions = await this.dataSource
      .getRepository(AuditLog)
      .createQueryBuilder('a')
      .select('DISTINCT a.action', 'action')
      .getRawMany<{ action: string }>();
    return { entityTypes: rows.map((r) => r.entityType).sort(), actions: actions.map((a) => a.action).sort() };
  }
}
