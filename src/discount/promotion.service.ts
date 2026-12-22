import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThanOrEqual, MoreThanOrEqual, Repository } from 'typeorm';
import type { SessionUser } from '../auth/session-user.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { DiscountCheckService } from '../common/discount-check.service.js';
import { businessRules } from '../common/rules.config.js';
import { Listing } from '../entities/catalog.entities.js';
import { Promotion } from '../entities/promotion.entity.js';
import { User, UserRole } from '../entities/user.entity.js';
import type { CreatePromotionDto } from './dto/promotion.dto.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * C3 – listed promotions (SRS R3: "evaluate listed promotions or custom claims").
 * Each promotion is judged with the same DiscountCheckService rule, using the
 * verified prices of that pack size in the 30 days BEFORE the promotion started,
 * so the sale price itself can never make the "was" price look genuine.
 */
@Injectable()
export class PromotionService {
  constructor(
    @InjectRepository(Promotion) private readonly promotions: Repository<Promotion>,
    @InjectRepository(Listing) private readonly listings: Repository<Listing>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly catalog: CatalogService,
    private readonly rule: DiscountCheckService,
  ) {}

  /** Promotions running now (or all of them with activeOnly = false), each with its verdict. */
  async list(activeOnly = true, now: Date = new Date()) {
    const rows = await this.promotions.find({
      where: activeOnly ? { startsAt: LessThanOrEqual(now), endsAt: MoreThanOrEqual(now) } : {},
      relations: { listing: { store: true, variant: { product: true } } },
      order: { startsAt: 'DESC' },
    });
    return Promise.all(rows.map((promotion) => this.withVerdict(promotion)));
  }

  async check(id: number) {
    const promotion = await this.promotions.findOne({ where: { id }, relations: { listing: { store: true, variant: { product: true } } } });
    if (!promotion) throw new NotFoundException('Promotion not found.');
    return this.withVerdict(promotion);
  }

  async create(user: SessionUser, dto: CreatePromotionDto) {
    if (dto.promoPrice >= dto.claimedOriginalPrice) throw new BadRequestException('The sale price must be lower than the "was" price.');
    const startsAt = dto.startsAt ? new Date(dto.startsAt) : new Date();
    const endsAt = new Date(dto.endsAt);
    if (endsAt <= startsAt) throw new BadRequestException('The promotion must end after it starts.');

    const listing = await this.listings.findOne({ where: { id: dto.listingId }, relations: { variant: { product: true } } });
    if (!listing) throw new NotFoundException('Listing not found.');
    if (user.role === UserRole.BrandAdmin) {
      const fresh = await this.users.findOneBy({ id: user.id });
      if (!fresh?.brandId || fresh.brandId !== listing.variant.product.brandId) throw new ForbiddenException('Brand accounts can only add promotions for their own products.');
    }

    const saved = await this.promotions.save(
      this.promotions.create({ listingId: listing.id, title: dto.title.trim(), claimedOriginalPrice: dto.claimedOriginalPrice, promoPrice: dto.promoPrice, startsAt, endsAt, createdById: user.id }),
    );
    return this.check(saved.id);
  }

  private async withVerdict(promotion: Promotion) {
    const start = promotion.startsAt;
    const from = new Date(start.getTime() - businessRules.inflationWindowDays * DAY_MS);
    const history = await this.catalog.getVerifiedHistoryBetween(promotion.listing.variantId, from, start);
    const result = this.rule.evaluate(promotion.claimedOriginalPrice, promotion.promoPrice, history, start);
    return {
      id: promotion.id,
      title: promotion.title,
      productId: promotion.listing.variant.productId,
      productName: promotion.listing.variant.product.name,
      productSlug: promotion.listing.variant.product.slug,
      variant: promotion.listing.variant.label,
      store: promotion.listing.store.name,
      claimedOriginalPrice: promotion.claimedOriginalPrice,
      promoPrice: promotion.promoPrice,
      startsAt: promotion.startsAt,
      endsAt: promotion.endsAt,
      ...result,
    };
  }
}
