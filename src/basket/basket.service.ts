import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { BasketOptimizerService, type BasketItem as OptimizerItem } from '../common/basket.service.js';
import { Listing, ProductVariant } from '../entities/catalog.entities.js';
import { Basket, BasketItem } from '../entities/engagement.entities.js';
import type { BasketItemDto, SaveBasketDto } from './dto/basket.dto.js';

/**
 * C9 – saved shopping baskets (SRS R9). Loads the current store prices for the
 * basket's variants from the database and passes them to the pure
 * BasketOptimizerService, which picks the single-store and split-store plans.
 */
@Injectable()
export class BasketService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(Basket) private readonly baskets: Repository<Basket>,
    @InjectRepository(ProductVariant) private readonly variants: Repository<ProductVariant>,
    @InjectRepository(Listing) private readonly listings: Repository<Listing>,
    private readonly optimizer: BasketOptimizerService,
  ) {}

  async list(userId: number) {
    const rows = await this.baskets.find({ where: { userId }, relations: { items: true }, order: { updatedAt: 'DESC' } });
    return rows.map((b) => ({ id: b.id, name: b.name, itemCount: b.items.length, updatedAt: b.updatedAt }));
  }

  async create(userId: number, dto: SaveBasketDto) {
    await this.requireVariants(dto.items);
    const basket = await this.baskets.save(this.baskets.create({ userId, name: dto.name.trim(), items: this.mergeItems(dto.items) as BasketItem[] }));
    return this.get(userId, basket.id);
  }

  /** Replaces the name and the whole item list in one transaction. */
  async update(userId: number, id: number, dto: SaveBasketDto) {
    await this.requireVariants(dto.items);
    await this.dataSource.transaction(async (manager) => {
      const basket = await manager.findOneBy(Basket, { id, userId });
      if (!basket) throw new NotFoundException('Basket not found.');
      basket.name = dto.name.trim();
      await manager.save(basket);
      await manager.delete(BasketItem, { basketId: id });
      await manager.save(this.mergeItems(dto.items).map((item) => manager.create(BasketItem, { ...item, basketId: id })));
    });
    return this.get(userId, id);
  }

  async remove(userId: number, id: number) {
    const result = await this.baskets.delete({ id, userId });
    if (!result.affected) throw new NotFoundException('Basket not found.');
    return { success: true };
  }

  /** Reload a saved basket with today's prices and both plans. */
  async get(userId: number, id: number) {
    const basket = await this.baskets.findOne({ where: { id, userId }, relations: { items: true } });
    if (!basket) throw new NotFoundException('Basket not found.');
    return {
      id: basket.id,
      name: basket.name,
      items: basket.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
      result: await this.optimize(basket.items),
    };
  }

  async optimize(items: Array<Pick<BasketItemDto, 'variantId' | 'quantity'>>) {
    return this.optimizer.optimize(await this.toOptimizerItems(this.mergeItems(items)));
  }

  /** Demo basket for guests: three grocery variants sold in several stores. */
  async demo() {
    const variants = await this.variants.find({ relations: { listings: true }, order: { id: 'DESC' }, take: 40 });
    const picked = variants.filter((v) => v.listings.length >= 3).slice(0, 4);
    return this.optimize(picked.map((v, index) => ({ variantId: v.id, quantity: index + 1 })));
  }

  /** Variant ids + quantities -> items with every store's current price for the optimizer. */
  private async toOptimizerItems(items: Array<{ variantId: number; quantity: number }>): Promise<OptimizerItem[]> {
    if (items.length === 0) return [];
    const variants = await this.variants.find({ where: { id: In(items.map((i) => i.variantId)) }, relations: { product: true } });
    const listings = await this.listings.find({ where: { variantId: In(items.map((i) => i.variantId)) }, relations: { store: true } });
    return items.map((item) => {
      const variant = variants.find((v) => v.id === item.variantId);
      return {
        id: `variant-${item.variantId}`,
        name: variant ? `${variant.product.name} (${variant.label})` : `Variant ${item.variantId}`,
        quantity: item.quantity,
        offers: listings
          .filter((l) => l.variantId === item.variantId && l.currentPrice !== null)
          .map((l) => ({ store: l.store.name, price: l.currentPrice as number, deliveryFee: l.store.deliveryFee, verified: l.lastVerified })),
      };
    });
  }

  /** The same variant added twice becomes one line with the quantities added up. */
  private mergeItems(items: Array<{ variantId: number; quantity: number }>) {
    const merged = new Map<number, number>();
    for (const item of items) merged.set(item.variantId, (merged.get(item.variantId) ?? 0) + item.quantity);
    return [...merged.entries()].map(([variantId, quantity]) => ({ variantId, quantity }));
  }

  private async requireVariants(items: BasketItemDto[]) {
    const ids = [...new Set(items.map((i) => i.variantId))];
    const found = await this.variants.countBy({ id: In(ids) });
    if (found !== ids.length) throw new BadRequestException('One or more products in the basket do not exist.');
  }
}
