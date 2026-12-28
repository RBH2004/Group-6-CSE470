import { BadRequestException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { DataSource, Repository } from 'typeorm';
import type { BrandContext } from '../brand-access/brand-context.js';
import { PlanService } from '../brand-access/plan.service.js';
import { invoiceNumber, sandboxCharge } from '../common/billing-rules.js';
import { Invoice, PaymentAttempt, Plan, Subscription } from '../entities/brand.entities.js';
import { CompetitorTrack, OrderUpload, PriceFeedUpload } from '../entities/intelligence.entities.js';
import { NotificationService } from '../notification/notification.service.js';
import type { UpgradeDto } from './dto/billing.dto.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * B10 – brand subscription plans.
 *  - Free and Pro with limits on tracked competitors, upload size and monthly exports
 *    (enforced on the server by PlanService, used by B2, B3, B5 and B6).
 *  - Upgrade goes through a payment SANDBOX: the plan changes only after a successful
 *    payment, a failed payment leaves it unchanged, and every successful one gets an invoice.
 */
@Injectable()
export class BillingService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(Plan) private readonly plans: Repository<Plan>,
    @InjectRepository(PaymentAttempt) private readonly payments: Repository<PaymentAttempt>,
    @InjectRepository(Invoice) private readonly invoices: Repository<Invoice>,
    @InjectRepository(CompetitorTrack) private readonly tracks: Repository<CompetitorTrack>,
    @InjectRepository(PriceFeedUpload) private readonly feedUploads: Repository<PriceFeedUpload>,
    @InjectRepository(OrderUpload) private readonly orderUploads: Repository<OrderUpload>,
    private readonly planService: PlanService,
    private readonly notifications: NotificationService,
  ) {}

  async overview(ctx: BrandContext) {
    const subscription = await this.planService.subscriptionOf(ctx.brandId);
    const [plans, invoices, payments, tracked, exportsUsed, lastFeed, lastOrders] = await Promise.all([
      this.plans.find({ order: { priceMonthly: 'ASC' } }),
      this.invoices.find({ where: { brandId: ctx.brandId }, order: { issuedAt: 'DESC' } }),
      this.payments.find({ where: { brandId: ctx.brandId }, order: { createdAt: 'DESC' }, take: 10 }),
      this.tracks.countBy({ brandId: ctx.brandId }),
      this.planService.exportsThisMonth(ctx.brandId),
      this.feedUploads.findOne({ where: { brandId: ctx.brandId }, order: { createdAt: 'DESC' } }),
      this.orderUploads.findOne({ where: { brandId: ctx.brandId }, order: { createdAt: 'DESC' } }),
    ]);
    const plan = subscription.plan;
    return {
      current: { code: plan.code, name: plan.name, startedAt: subscription.startedAt, currentPeriodEnd: subscription.currentPeriodEnd },
      plans: plans.map((p) => ({ code: p.code, name: p.name, description: p.description, priceMonthly: p.priceMonthly, maxCompetitors: p.maxCompetitors, maxUploadRows: p.maxUploadRows, maxUploadBytes: p.maxUploadBytes, monthlyExports: p.monthlyExports })),
      usage: {
        trackedCompetitors: { used: tracked, limit: plan.maxCompetitors },
        exportsThisMonth: { used: exportsUsed, limit: plan.monthlyExports },
        uploadRows: { lastUpload: Math.max(lastFeed?.totalRows ?? 0, (lastOrders?.acceptedRows ?? 0) + (lastOrders?.rejectedRows ?? 0)), limit: plan.maxUploadRows },
        uploadSize: { limit: plan.maxUploadBytes },
      },
      invoices: invoices.map((i) => this.invoiceView(i)),
      payments: payments.map((p) => ({ id: p.id, planCode: p.planCode, amount: p.amount, cardLast4: p.cardLast4, status: p.status, failureReason: p.failureReason, createdAt: p.createdAt })),
      sandboxCards: [
        { number: '4242 4242 4242 4242', result: 'succeeds' },
        { number: '4000 0000 0000 0002', result: 'declined' },
        { number: '4000 0000 0000 9995', result: 'insufficient funds' },
      ],
    };
  }

  async upgrade(ctx: BrandContext, dto: UpgradeDto, now: Date = new Date()) {
    const subscription = await this.planService.subscriptionOf(ctx.brandId);
    if (subscription.plan.code === dto.planCode) throw new BadRequestException(`You are already on the ${subscription.plan.name} plan.`);
    const plan = await this.plans.findOneBy({ code: dto.planCode });
    if (!plan) throw new NotFoundException('Unknown plan.');
    const [month, year] = dto.expiry.split('/').map(Number);
    if (new Date(2000 + year, month, 1) <= now) throw new BadRequestException('This card has expired.');

    const digits = dto.cardNumber.replace(/\D/g, '');
    const reference = `sbx_${randomUUID().slice(0, 18)}`;
    const result = sandboxCharge(digits, reference);
    const payment = await this.payments.save(
      this.payments.create({ brandId: ctx.brandId, userId: ctx.userId, planCode: plan.code, amount: plan.priceMonthly, cardLast4: digits.slice(-4), status: result.status, failureReason: result.status === 'failed' ? result.reason : null, reference }),
    );
    if (result.status === 'failed') {
      // The plan is NOT changed.
      throw new HttpException({ statusCode: 402, message: `Payment failed: ${result.reason} Your plan was not changed.`, paymentId: payment.id }, HttpStatus.PAYMENT_REQUIRED);
    }

    const invoice = await this.dataSource.transaction(async (manager) => {
      const periodEnd = new Date(now.getTime() + 30 * DAY_MS);
      await manager.update(Subscription, subscription.id, { planId: plan.id, startedAt: now, currentPeriodEnd: periodEnd });
      const yearStart = new Date(now.getFullYear(), 0, 1);
      const sequence = (await manager.getRepository(Invoice).createQueryBuilder('i').where('i.issuedAt >= :yearStart', { yearStart }).getCount()) + 1;
      return manager.save(
        manager.create(Invoice, {
          number: invoiceNumber(now, sequence),
          brandId: ctx.brandId,
          paymentId: payment.id,
          planCode: plan.code,
          description: `BrandTruth ${plan.name} plan, 1 month`,
          amount: plan.priceMonthly,
          periodStart: now,
          periodEnd,
          billedTo: `${ctx.brandName} (${dto.cardholder.trim()})`,
        }),
      );
    });
    await this.notifications.notify(ctx.userId, 'brand', `Upgraded to ${plan.name}`, `Payment of ৳${plan.priceMonthly} succeeded. Invoice ${invoice.number}.`);
    return { success: true, message: `Payment succeeded. ${ctx.brandName} is now on the ${plan.name} plan.`, invoice: this.invoiceView(invoice) };
  }

  /** Back to Free at once (no refund in the sandbox). Existing data stays; new usage follows Free limits. */
  async downgrade(ctx: BrandContext) {
    const subscription = await this.planService.subscriptionOf(ctx.brandId);
    if (subscription.plan.code === 'free') throw new BadRequestException('You are already on the Free plan.');
    const free = await this.plans.findOneByOrFail({ code: 'free' });
    await this.dataSource.getRepository(Subscription).update(subscription.id, { planId: free.id, startedAt: new Date(), currentPeriodEnd: null });
    return { success: true, message: 'Switched to the Free plan. Free limits apply to new competitors, uploads and exports.' };
  }

  async invoice(ctx: BrandContext, id: number) {
    const invoice = await this.invoices.findOneBy({ id, brandId: ctx.brandId });
    if (!invoice) throw new NotFoundException('Invoice not found.');
    const payment = await this.payments.findOneBy({ id: invoice.paymentId });
    return { ...this.invoiceView(invoice), payment: payment && { reference: payment.reference, cardLast4: payment.cardLast4, paidAt: payment.createdAt } };
  }

  private invoiceView(i: Invoice) {
    return { id: i.id, number: i.number, description: i.description, planCode: i.planCode, amount: i.amount, periodStart: i.periodStart, periodEnd: i.periodEnd, billedTo: i.billedTo, issuedAt: i.issuedAt };
  }
}
