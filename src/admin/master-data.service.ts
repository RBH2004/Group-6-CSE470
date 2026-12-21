import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, type EntityTarget, type ObjectLiteral } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import type { SessionUser } from '../auth/session-user.js';
import { Category, Channel, Listing, Product, ProductVariant, Region, Store, Unit } from '../entities/catalog.entities.js';
import type { MasterDataDto, MasterType } from './dto/admin.dto.js';

type Row = ObjectLiteral & { id: number; active: boolean };

const ENTITY: Record<MasterType, EntityTarget<Row>> = {
  categories: Category,
  units: Unit,
  regions: Region,
  channels: Channel,
  stores: Store,
};

const SINGULAR: Record<MasterType, string> = { categories: 'category', units: 'unit', regions: 'region', channels: 'channel', stores: 'store' };

/**
 * P9 – master data (categories, units, regions, channels, stores).
 * Deactivating hides a value from new submissions and forms but keeps every past price.
 * Delete is only allowed while nothing uses the value; otherwise deactivate it.
 * Every change is written to the audit trail (P8).
 */
@Injectable()
export class MasterDataService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Optional() private readonly audit?: AuditService,
  ) {}

  async list(type: MasterType) {
    const m = this.dataSource.manager;
    const rows = (await m.find(ENTITY[type], {
      relations: type === 'stores' ? { channel: true, region: true } : undefined,
      order: { name: 'ASC' } as never,
    } as never)) as Row[];
    const usage = await this.usageCounts(m, type);
    return rows.map((row) => ({ ...row, usage: usage.get(row.id) ?? 0 }));
  }

  /** Active values only – what every form (submission, feed upload, listing import) offers. */
  async options() {
    const m = this.dataSource.manager;
    const [categories, units, regions, channels, stores] = await Promise.all([
      m.find(Category, { where: { active: true }, order: { name: 'ASC' } }),
      m.find(Unit, { where: { active: true }, order: { code: 'ASC' } }),
      m.find(Region, { where: { active: true }, order: { name: 'ASC' } }),
      m.find(Channel, { where: { active: true }, order: { name: 'ASC' } }),
      m.find(Store, { where: { active: true }, relations: { channel: true, region: true }, order: { name: 'ASC' } }),
    ]);
    return { categories, units, regions, channels, stores };
  }

  async create(type: MasterType, dto: MasterDataDto, actor: SessionUser) {
    return this.dataSource.transaction(async (m) => {
      const values = await this.validate(m, type, dto, true);
      await this.ensureUnique(m, type, values);
      const row = (await m.save(m.create(ENTITY[type], { ...values, active: true }))) as Row;
      await this.audit?.record({ action: `${SINGULAR[type]}.created`, entityType: SINGULAR[type], entityId: row.id, actor, summary: `Created ${SINGULAR[type]} "${row.name ?? row.code}"`, details: values }, m);
      return row;
    });
  }

  async update(type: MasterType, id: number, dto: MasterDataDto, actor: SessionUser) {
    return this.dataSource.transaction(async (m) => {
      const row = await this.find(m, type, id);
      const values = await this.validate(m, type, dto, false);
      if (type === 'units' && values.dimension && values.dimension !== row.dimension && (await this.usage(m, type, id)) > 0) {
        throw new BadRequestException('This unit is used by product variants, so its dimension cannot change.');
      }
      if (type === 'channels' && values.kind && values.kind !== row.kind && (await this.usage(m, type, id)) > 0) {
        throw new BadRequestException('Stores use this channel, so its kind cannot change.');
      }
      await this.ensureUnique(m, type, values, id);
      const before = { ...row };
      await m.update(ENTITY[type], id, values as never);
      await this.audit?.record({ action: `${SINGULAR[type]}.updated`, entityType: SINGULAR[type], entityId: id, actor, summary: `Updated ${SINGULAR[type]} "${row.name ?? row.code}"`, details: { before: strip(before), after: values } }, m);
      return this.find(m, type, id);
    });
  }

  async setActive(type: MasterType, id: number, active: boolean, reason: string, actor: SessionUser) {
    return this.dataSource.transaction(async (m) => {
      const row = await this.find(m, type, id);
      if (row.active === active) return row;
      await m.update(ENTITY[type], id, { active } as never);
      const verb = active ? 'reactivated' : 'deactivated';
      await this.audit?.record({ action: `${SINGULAR[type]}.${verb}`, entityType: SINGULAR[type], entityId: id, actor, summary: `${capitalize(verb)} ${SINGULAR[type]} "${row.name ?? row.code}": ${reason}`, details: { reason, usage: await this.usage(m, type, id) } }, m);
      return { ...row, active };
    });
  }

  async remove(type: MasterType, id: number, actor: SessionUser) {
    return this.dataSource.transaction(async (m) => {
      const row = await this.find(m, type, id);
      const used = await this.usage(m, type, id);
      if (used > 0) throw new ConflictException(`This ${SINGULAR[type]} is used by ${used} record(s). Deactivate it instead so history is kept.`);
      await m.delete(ENTITY[type], id);
      await this.audit?.record({ action: `${SINGULAR[type]}.deleted`, entityType: SINGULAR[type], entityId: id, actor, summary: `Deleted unused ${SINGULAR[type]} "${row.name ?? row.code}"` }, m);
      return { deleted: true };
    });
  }

  // ---------- helpers ----------

  private async find(m: EntityManager, type: MasterType, id: number) {
    const row = (await m.findOne(ENTITY[type], { where: { id } as never })) as Row | null;
    if (!row) throw new NotFoundException(`${capitalize(SINGULAR[type])} not found.`);
    return row;
  }

  /** Picks the fields each type uses, checks required ones and that referenced rows are active. */
  private async validate(m: EntityManager, type: MasterType, dto: MasterDataDto, creating: boolean): Promise<Record<string, unknown>> {
    const need = (field: keyof MasterDataDto) => {
      if (creating && (dto[field] === undefined || dto[field] === null || dto[field] === '')) throw new BadRequestException(`${String(field)} is required.`);
    };
    const pick = (fields: (keyof MasterDataDto)[]) => Object.fromEntries(fields.filter((f) => dto[f] !== undefined).map((f) => [f, typeof dto[f] === 'string' ? (dto[f] as string).trim() : dto[f]]));
    switch (type) {
      case 'categories':
      case 'regions':
        need('name');
        return pick(['name']);
      case 'units':
        ['code', 'name', 'dimension', 'toBase'].forEach((f) => need(f as keyof MasterDataDto));
        return pick(['code', 'name', 'dimension', 'toBase']);
      case 'channels':
        need('name');
        need('kind');
        return pick(['name', 'kind']);
      case 'stores': {
        need('name');
        need('channelId');
        need('regionId');
        if (dto.channelId !== undefined && !(await m.findOneBy(Channel, { id: dto.channelId, active: true }))) throw new BadRequestException('Choose an active channel from the master data.');
        if (dto.regionId !== undefined && !(await m.findOneBy(Region, { id: dto.regionId, active: true }))) throw new BadRequestException('Choose an active region from the master data.');
        return pick(['name', 'channelId', 'regionId', 'deliveryFee']);
      }
    }
  }

  private async ensureUnique(m: EntityManager, type: MasterType, values: Record<string, unknown>, exceptId?: number) {
    const key = type === 'units' ? 'code' : 'name';
    const value = values[key];
    if (value === undefined) return;
    const existing = (await m.findOne(ENTITY[type], { where: { [key]: value } as never })) as Row | null;
    if (existing && existing.id !== exceptId) throw new ConflictException(`A ${SINGULAR[type]} called "${value as string}" already exists.`);
  }

  private async usage(m: EntityManager, type: MasterType, id: number) {
    return (await this.usageCounts(m, type, id)).get(id) ?? 0;
  }

  /** How many rows reference each value (products, variants, stores or listings). */
  private async usageCounts(m: EntityManager, type: MasterType, onlyId?: number) {
    const [entity, column]: [EntityTarget<ObjectLiteral>, string] =
      type === 'categories' ? [Product, 'categoryId'] : type === 'units' ? [ProductVariant, 'unitId'] : type === 'regions' ? [Store, 'regionId'] : type === 'channels' ? [Store, 'channelId'] : [Listing, 'storeId'];
    const qb = m.getRepository(entity).createQueryBuilder('t').select(`t.${column}`, 'id').addSelect('COUNT(*)', 'n').groupBy(`t.${column}`);
    if (onlyId !== undefined) qb.where(`t.${column} = :id`, { id: onlyId });
    const rows = await qb.getRawMany<{ id: number; n: string | number }>();
    return new Map(rows.map((r) => [Number(r.id), Number(r.n)]));
  }
}

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function strip(row: Row) {
  const { channel: _c, region: _r, ...rest } = row as Row & { channel?: unknown; region?: unknown };
  return rest;
}
