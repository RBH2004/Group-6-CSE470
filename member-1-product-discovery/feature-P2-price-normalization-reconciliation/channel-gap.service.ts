import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThanOrEqual, Repository } from 'typeorm';
import { PriceNormalizationService } from '../common/price-normalization.service.js';
import { channelGaps, type ChannelPoint } from '../common/reconciliation.js';
import { businessRules } from '../common/rules.config.js';
import { Product } from '../entities/catalog.entities.js';
import { PriceObservation } from '../entities/price-observation.entity.js';
import type { NormalizeOfferDto } from './dto/normalize.dto.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * P2 – price normalization calculator and online vs in-store reconciliation.
 * Each store contributes one point per variant: its newest verified price in the
 * window, plus the delivery fee for online stores (what the shopper really pays).
 */
@Injectable()
export class ChannelGapService {
  constructor(
    @InjectRepository(Product) private readonly products: Repository<Product>,
    @InjectRepository(PriceObservation) private readonly observations: Repository<PriceObservation>,
    private readonly normalization: PriceNormalizationService,
  ) {}

  normalize(dto: NormalizeOfferDto) {
    try {
      return this.normalization.normalizeOffer(dto);
    } catch (error) {
      throw new BadRequestException((error as Error).message);
    }
  }

  async forProduct(slug: string, days: number = businessRules.channelGapWindowDays) {
    const product = await this.products.findOne({ where: { slug }, relations: { variants: { unit: true } } });
    if (!product) throw new NotFoundException('Product not found.');
    const since = new Date(Date.now() - days * DAY_MS);
    const variantIds = product.variants.map((v) => v.id);
    const rows = variantIds.length
      ? await this.observations.find({
          where: { verified: true, observedAt: MoreThanOrEqual(since), listing: { variantId: In(variantIds) } },
          relations: { listing: { store: { channel: true, region: true } } },
          order: { observedAt: 'DESC' },
        })
      : [];
    const relevant = rows.filter((row) => variantIds.includes(row.listing.variantId));

    const variants = product.variants.map((variant) => {
      const newestPerListing = new Map<number, PriceObservation>();
      for (const row of relevant) {
        if (row.listing.variantId === variant.id && !newestPerListing.has(row.listingId)) newestPerListing.set(row.listingId, row);
      }
      const stores = [...newestPerListing.values()].map((row) => {
        const store = row.listing.store;
        const deliveryFee = store.channel.kind === 'online' ? Number(store.deliveryFee ?? 0) : 0;
        return {
          store: store.name,
          channel: store.channel.name,
          channelKind: store.channel.kind,
          region: store.region.name,
          shelfPrice: row.price,
          deliveryFee,
          effectivePrice: Math.round((row.price + deliveryFee) * 100) / 100,
          observedAt: row.observedAt,
        };
      });
      const points: ChannelPoint[] = stores.map((s) => ({ price: s.effectivePrice, channelKind: s.channelKind, region: s.region }));
      return { variantId: variant.id, label: variant.label, unit: variant.unit?.code ?? null, stores, ...channelGaps(points) };
    });

    return {
      product: { id: product.id, name: product.name, slug: product.slug },
      windowDays: days,
      method:
        'Each store’s newest verified price in the window. Online prices include the store’s delivery fee. Gap = in-store median in the region − online median (online stores deliver nationwide).',
      variants,
    };
  }
}
