import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThanOrEqual, type EntityManager, type Repository } from 'typeorm';
import { limitError } from '../common/billing-rules.js';
import { ExportRecord, Plan, Subscription } from '../entities/brand.entities.js';

/**
 * B10 – the one place that knows a brand's plan and enforces its limits on the server.
 * B2 (upload size), B3 (tracked competitors), B5 (exports) and B6 (upload size) call it.
 */
@Injectable()
export class PlanService {
  constructor(
    @InjectRepository(Plan) private readonly plans: Repository<Plan>,
    @InjectRepository(Subscription) private readonly subscriptions: Repository<Subscription>,
    @InjectRepository(ExportRecord) private readonly exports: Repository<ExportRecord>,
  ) {}

  /** Every approved brand has a subscription; a missing one is created on the Free plan. */
  async subscriptionOf(brandId: number, manager?: EntityManager): Promise<Subscription> {
    const subs = manager ? manager.getRepository(Subscription) : this.subscriptions;
    const existing = await subs.findOne({ where: { brandId }, relations: { plan: true } });
    if (existing) return existing;
    const plans = manager ? manager.getRepository(Plan) : this.plans;
    const free = await plans.findOneByOrFail({ code: 'free' });
    const created = await subs.save(subs.create({ brandId, planId: free.id, startedAt: new Date(), currentPeriodEnd: null }));
    created.plan = free;
    return created;
  }

  async planOf(brandId: number): Promise<Plan> {
    return (await this.subscriptionOf(brandId)).plan;
  }

  /** Throws 403 if an upload of this size / row count is over the plan limit. */
  async assertUploadAllowed(brandId: number, bytes: number, rows: number) {
    const plan = await this.planOf(brandId);
    if (bytes > plan.maxUploadBytes) {
      throw new ForbiddenException(`This file is ${Math.ceil(bytes / 1024)} KB; your ${plan.name} plan allows ${Math.round(plan.maxUploadBytes / 1024)} KB per upload. Upgrade to Pro for larger files.`);
    }
    const error = limitError('rows per upload', 0, rows, plan.maxUploadRows, plan.name);
    if (error) throw new ForbiddenException(error);
  }

  async assertCompetitorSlot(brandId: number, tracked: number) {
    const plan = await this.planOf(brandId);
    const error = limitError('tracked competitors', tracked, 1, plan.maxCompetitors, plan.name);
    if (error) throw new ForbiddenException(error);
  }

  async exportsThisMonth(brandId: number, now: Date = new Date()): Promise<number> {
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    return this.exports.countBy({ brandId, createdAt: MoreThanOrEqual(monthStart) });
  }

  /** Checks the monthly export limit and records the export. */
  async useExport(brandId: number, userId: number, report: string) {
    const plan = await this.planOf(brandId);
    const error = limitError('CSV exports per month', await this.exportsThisMonth(brandId), 1, plan.monthlyExports, plan.name);
    if (error) throw new ForbiddenException(error);
    await this.exports.save(this.exports.create({ brandId, userId, report }));
  }
}
