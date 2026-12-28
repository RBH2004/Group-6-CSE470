import { BadRequestException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { businessRules } from '../common/rules.config.js';
import { WatchlistService } from '../common/watchlist.service.js';
import { Listing, Product } from '../entities/catalog.entities.js';
import { WatchlistAlert } from '../entities/engagement.entities.js';
import { DemandEventService } from '../analytics/demand-event.service.js';
import { NotificationService } from '../notification/notification.service.js';
import type { CreateAlertDto, UpdateAlertDto } from './dto/watchlist.dto.js';

/**
 * C6 – watchlist and scheduled price-drop alerts (SRS R6).
 * CRUD for a customer's alerts, plus a cron job every 15 minutes that compares
 * each active alert with the lowest VERIFIED current price and notifies once.
 */
@Injectable()
export class WatchlistAlertService {
  private readonly logger = new Logger(WatchlistAlertService.name);

  constructor(
    @InjectRepository(WatchlistAlert) private readonly alerts: Repository<WatchlistAlert>,
    @InjectRepository(Product) private readonly products: Repository<Product>,
    @InjectRepository(Listing) private readonly listings: Repository<Listing>,
    private readonly rule: WatchlistService,
    private readonly notifications: NotificationService,
    /** B5/B7/B9 demand signals: watchlist adds and alert triggers. */
    @Optional() private readonly demand?: DemandEventService,
  ) {}

  async list(userId: number) {
    const rows = await this.alerts.find({ where: { userId }, relations: { product: true }, order: { createdAt: 'DESC' } });
    const prices = await this.lowestVerifiedPrices(rows.map((a) => a.productId));
    return rows.map((alert) => ({
      id: alert.id,
      productId: alert.productId,
      productName: alert.product.name,
      productSlug: alert.product.slug,
      targetPrice: alert.targetPrice,
      percentageDrop: alert.percentageDrop,
      baselinePrice: alert.baselinePrice,
      threshold: this.rule.threshold(alert),
      currentVerifiedPrice: prices.get(alert.productId) ?? null,
      triggered: alert.triggered,
      active: alert.active,
      status: !alert.active ? 'Paused' : alert.triggered ? 'Triggered' : 'Armed',
      lastTriggeredAt: alert.lastTriggeredAt,
      lastCheckedAt: alert.lastCheckedAt,
    }));
  }

  async create(userId: number, dto: CreateAlertDto) {
    this.requireExactlyOneThreshold(dto.targetPrice, dto.percentageDrop);
    const product = await this.products.findOneBy({ id: dto.productId });
    if (!product) throw new NotFoundException('Product not found.');
    const baselinePrice = (await this.lowestVerifiedPrices([dto.productId])).get(dto.productId) ?? null;
    if (dto.percentageDrop !== undefined && baselinePrice === null) {
      throw new BadRequestException('This product has no verified price yet, so a percentage alert has nothing to start from. Use a target price.');
    }
    const alert = await this.alerts.save(
      this.alerts.create({
        userId,
        productId: dto.productId,
        targetPrice: dto.targetPrice ?? null,
        percentageDrop: dto.percentageDrop ?? null,
        baselinePrice,
        triggered: false,
        active: true,
      }),
    );
    await this.demand?.record('watchlist_add', { userId }, { productId: product.id, categoryId: product.categoryId });
    return { success: true, alert };
  }

  /** Edit the threshold (re-arms the alert) or pause / resume it. */
  async update(userId: number, id: number, dto: UpdateAlertDto) {
    const alert = await this.alerts.findOneBy({ id, userId });
    if (!alert) throw new NotFoundException('Alert not found.');

    if (dto.targetPrice !== undefined || dto.percentageDrop !== undefined) {
      this.requireExactlyOneThreshold(dto.targetPrice, dto.percentageDrop);
      alert.targetPrice = dto.targetPrice ?? null;
      alert.percentageDrop = dto.percentageDrop ?? null;
      alert.baselinePrice = (await this.lowestVerifiedPrices([alert.productId])).get(alert.productId) ?? alert.baselinePrice;
      alert.triggered = false; // a new threshold starts armed
    }
    if (dto.active !== undefined) alert.active = dto.active;
    await this.alerts.save(alert);
    return { success: true, alert };
  }

  async remove(userId: number, id: number) {
    const result = await this.alerts.delete({ id, userId });
    if (!result.affected) throw new NotFoundException('Alert not found.');
    return { success: true, message: 'Alert removed' };
  }

  /** Runs every 15 minutes (businessRules.alertCheckMinutes). */
  @Cron(`0 */${businessRules.alertCheckMinutes} * * * *`, { name: 'watchlist-alerts' })
  async scheduledCheck() {
    const result = await this.checkAll();
    if (result.fired || result.rearmed) this.logger.log(`Watchlist check: ${JSON.stringify(result)}`);
  }

  /** Evaluates every active alert once. Also callable by a moderator for the demo. */
  async checkAll(now: Date = new Date()) {
    const active = await this.alerts.find({ where: { active: true }, relations: { product: true } });
    const prices = await this.lowestVerifiedPrices([...new Set(active.map((a) => a.productId))]);
    let fired = 0;
    let rearmed = 0;

    for (const alert of active) {
      const price = prices.get(alert.productId) ?? null; // null = no verified price -> ignored
      const decision = this.rule.decide(alert, price);
      alert.lastCheckedAt = now;
      alert.lastCheckedPrice = price;
      if (decision === 'fire') {
        alert.triggered = true;
        alert.lastTriggeredAt = now;
        fired += 1;
        await this.demand?.record('alert_trigger', { userId: alert.userId }, { productId: alert.productId, categoryId: alert.product.categoryId });
        await this.notifications.notify(
          alert.userId,
          'price_alert',
          `Price drop: ${alert.product.name}`,
          `${alert.product.name} now has a verified price of ৳${price} (your alert: ৳${this.rule.threshold(alert)}).`,
        );
      } else if (decision === 'rearm') {
        alert.triggered = false;
        rearmed += 1;
      }
    }
    await this.alerts.save(active);
    return { checked: active.length, fired, rearmed, at: now.toISOString() };
  }

  /** Lowest current price per product, counting only listings whose latest price is verified. */
  async lowestVerifiedPrices(productIds: number[]): Promise<Map<number, number>> {
    const map = new Map<number, number>();
    if (productIds.length === 0) return map;
    const rows = await this.listings.find({ where: { lastVerified: true, variant: { productId: In(productIds) } }, relations: { variant: true } });
    for (const listing of rows) {
      if (listing.currentPrice === null) continue;
      const current = map.get(listing.variant.productId);
      if (current === undefined || listing.currentPrice < current) map.set(listing.variant.productId, listing.currentPrice);
    }
    return map;
  }

  private requireExactlyOneThreshold(targetPrice?: number, percentageDrop?: number) {
    if ((targetPrice === undefined) === (percentageDrop === undefined)) {
      throw new BadRequestException('Give either a target price or a percentage drop (exactly one).');
    }
  }
}
