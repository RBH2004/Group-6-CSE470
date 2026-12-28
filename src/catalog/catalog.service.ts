import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, MoreThanOrEqual, Repository } from 'typeorm';
import { DemandEventService, type DemandActor } from '../analytics/demand-event.service.js';
import { isStale } from '../common/price-analytics.js';
import { PriceNormalizationService } from '../common/price-normalization.service.js';
import { businessRules } from '../common/rules.config.js';
import { Brand, Category, Channel, Product, Region } from '../entities/catalog.entities.js';
import { PriceObservation } from '../entities/price-observation.entity.js';
import type { SearchProductsDto } from './dto/search-products.dto.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** One store's current price for one variant, as shown in the comparison table. */
export interface PriceRow {
  listingId: number;
  variantId: number;
  variant: string;
  store: string;
  storeId: number;
  channel: string;
  region: string;
  price: number;
  perUnit: number | null;
  perUnitLabel: string | null;
  date: string;
  verified: boolean;
  stale: boolean;
  /** B2: the price comes from the brand's official price feed (shown as "Brand-declared"). */
  brandDeclared: boolean;
}

export type ProductSummary = ReturnType<CatalogService['toSummary']>;

/**
 * C1 – unified product search and price comparison (SRS R1).
 * Keyword / category / brand run in SQL; channel, region, verified-only and the
 * price range are applied to each product's store listings; results are sorted
 * cheapest-first by normalized per-unit price (PriceNormalizationService).
 */
@Injectable()
export class CatalogService {
  constructor(
    @InjectRepository(Product) private readonly products: Repository<Product>,
    @InjectRepository(PriceObservation) private readonly observations: Repository<PriceObservation>,
    @InjectRepository(Category) private readonly categories: Repository<Category>,
    @InjectRepository(Brand) private readonly brands: Repository<Brand>,
    @InjectRepository(Channel) private readonly channels: Repository<Channel>,
    @InjectRepository(Region) private readonly regions: Repository<Region>,
    private readonly normalization: PriceNormalizationService,
    /** B5 demand signals (searches). Optional so the catalog works without analytics. */
    @Optional() private readonly demand?: DemandEventService,
  ) {}

  async search(filter: SearchProductsDto = {}, actor?: DemandActor) {
    const qb = this.products
      .createQueryBuilder('product')
      .innerJoinAndSelect('product.brand', 'brand')
      .innerJoinAndSelect('product.category', 'category')
      .leftJoinAndSelect('product.variants', 'variant')
      .leftJoinAndSelect('variant.unit', 'unit')
      .leftJoinAndSelect('variant.listings', 'listing')
      .leftJoinAndSelect('listing.store', 'store')
      .leftJoinAndSelect('store.channel', 'channel')
      .leftJoinAndSelect('store.region', 'region');

    const query = filter.q?.trim().toLowerCase();
    if (query) {
      qb.andWhere('(LOWER(product.name) LIKE :q OR LOWER(brand.name) LIKE :q OR LOWER(category.name) LIKE :q)', { q: `%${query}%` });
    }
    if (filter.category && filter.category !== 'all') qb.andWhere('category.name = :category', { category: filter.category });
    if (filter.brand && filter.brand !== 'all') qb.andWhere('brand.name = :brand', { brand: filter.brand });

    const rowFilter = (row: PriceRow) =>
      (!filter.channel || filter.channel === 'all' || row.channel === filter.channel) &&
      (!filter.region || filter.region === 'all' || row.region === filter.region) &&
      (!filter.verifiedOnly || row.verified);

    const listingFilterActive = Boolean((filter.channel && filter.channel !== 'all') || (filter.region && filter.region !== 'all') || filter.verifiedOnly);

    const priceFilterActive = filter.minPrice !== undefined || filter.maxPrice !== undefined;
    const inPriceRange = (price: number) => (filter.minPrice === undefined || price >= filter.minPrice) && (filter.maxPrice === undefined || price <= filter.maxPrice);

    let results = (await qb.getMany())
      .map((product) => this.toSummary(product, rowFilter))
      // a channel/region/verified filter removes products with no matching store listing
      .filter((summary) => !listingFilterActive || summary.prices.length > 0)
      // the price range applies to the headline (cheapest) offer
      .filter((summary) => !priceFilterActive || (summary.prices.length > 0 && inPriceRange(summary.currentPrice)));

    results = this.sortResults(results, filter.sort ?? 'unit');
    if (actor && (query || (filter.category && filter.category !== 'all'))) await this.recordSearch(filter, results, actor);
    return results.slice(0, businessRules.maxSearchResults);
  }

  /** B5: one "search" demand signal, tagged with the category and region searched (if any). */
  private async recordSearch(filter: SearchProductsDto, results: ProductSummary[], actor: DemandActor) {
    if (!this.demand) return;
    const category = filter.category && filter.category !== 'all' ? await this.categories.findOneBy({ name: filter.category }) : results[0] ? await this.categories.findOneBy({ name: results[0].category }) : null;
    const region = filter.region && filter.region !== 'all' ? await this.regions.findOneBy({ name: filter.region }) : null;
    await this.demand.record('search', actor, { categoryId: category?.id ?? null, regionId: region?.id ?? null, query: filter.q ?? filter.category ?? null });
  }

  /** Cheapest first. Products without any price go last. */
  sortResults(results: ProductSummary[], sort: 'unit' | 'price' | 'name'): ProductSummary[] {
    const key = (p: ProductSummary) => (sort === 'unit' ? (p.bestPerUnit ?? Number.POSITIVE_INFINITY) : p.prices.length ? p.currentPrice : Number.POSITIVE_INFINITY);
    return [...results].sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : key(a) - key(b) || a.name.localeCompare(b.name)));
  }

  /** Product page header + full comparison table. Unknown slug -> 404 (no silent fallback). */
  async getProductDetail(slug: string) {
    return this.toDetail(await this.findBySlug(slug));
  }

  toDetail(product: Product) {
    const summary = this.toSummary(product);
    const verified = summary.prices.filter((p) => p.verified).map((p) => p.price);
    return {
      product: summary,
      low: verified.length ? Math.min(...verified) : null,
      high: verified.length ? Math.max(...verified) : null,
      average: verified.length ? Math.round(verified.reduce((sum, p) => sum + p, 0) / verified.length) : null,
      priceRows: summary.prices,
    };
  }

  async findBySlug(slug: string): Promise<Product> {
    const product = await this.products.findOne({
      where: { slug },
      relations: { brand: true, category: true, variants: { unit: true, listings: { store: { channel: true, region: true } } } },
    });
    if (!product) throw new NotFoundException(`No product with slug "${slug}".`);
    return product;
  }

  /** The requested variant of a product, or its first variant. 404 if the product does not exist. */
  async resolveVariant(productId: number, variantId?: number): Promise<{ id: number; label: string }> {
    const product = await this.products.findOne({ where: { id: productId }, relations: { variants: true } });
    if (!product) throw new NotFoundException(`No product with id ${productId}.`);
    const variants = [...product.variants].sort((a, b) => a.id - b.id);
    const variant = variantId ? variants.find((v) => v.id === variantId) : variants[0];
    if (!variant) throw new BadRequestException(variantId ? `Variant ${variantId} does not belong to this product.` : 'This product has no variants.');
    return { id: variant.id, label: variant.label };
  }

  /** Price history of a product over the last `days` days (oldest first). */
  async getPriceHistory(productId: number, days: number, verifiedOnly = false, variantId?: number) {
    const rows = await this.observations.find({
      where: {
        observedAt: MoreThanOrEqual(new Date(Date.now() - days * DAY_MS)),
        listing: { variant: variantId ? { id: variantId, productId } : { productId } },
        ...(verifiedOnly ? { verified: true } : {}),
      },
      relations: { listing: { store: { channel: true }, variant: true } },
      order: { observedAt: 'ASC' },
    });
    return rows.map((obs) => ({
      price: obs.price,
      date: obs.observedAt.toISOString(),
      store: obs.listing.store.name,
      channel: obs.listing.store.channel.name,
      variant: obs.listing.variant.label,
      verified: obs.verified,
    }));
  }

  /** Verified prices of one variant between two moments (C3 promotions look at the 30 days before the start). */
  async getVerifiedHistoryBetween(variantId: number, from: Date, to: Date) {
    const rows = await this.observations.find({
      where: { observedAt: Between(from, to), verified: true, listing: { variantId } },
      relations: { listing: { store: { channel: true } } },
      order: { observedAt: 'ASC' },
    });
    return rows.map((obs) => ({
      price: obs.price,
      date: obs.observedAt.toISOString(),
      store: obs.listing.store.name,
      channel: obs.listing.store.channel.name,
      verified: obs.verified,
    }));
  }

  async getFilters() {
    const [categories, brands, channels, regions] = await Promise.all([
      this.categories.find({ order: { name: 'ASC' } }),
      this.brands.find({ order: { name: 'ASC' } }),
      this.channels.find({ order: { name: 'ASC' } }),
      this.regions.find({ order: { name: 'ASC' } }),
    ]);
    return {
      categories: categories.map((c) => c.name),
      brands: brands.map((b) => b.name),
      channels: channels.map((c) => c.name),
      regions: regions.map((r) => r.name),
      sorts: ['unit', 'price', 'name'],
    };
  }

  /** Flattens product -> variants -> listings into the card shape used by the client. */
  toSummary(product: Product, rowFilter: (row: PriceRow) => boolean = () => true) {
    const now = new Date();
    const prices: PriceRow[] = (product.variants ?? [])
      .flatMap((variant) =>
        (variant.listings ?? [])
          .filter((listing) => listing.currentPrice !== null)
          .map((listing) => {
            const price = listing.currentPrice as number;
            const unit = this.normalization.perUnitPrice(price, variant.quantity, variant.unit?.code ?? 'pcs');
            return {
              listingId: listing.id,
              variantId: variant.id,
              variant: variant.label,
              store: listing.store.name,
              storeId: listing.storeId,
              channel: listing.store.channel.name,
              region: listing.store.region?.name ?? '',
              price,
              perUnit: unit?.perUnit ?? null,
              perUnitLabel: unit?.perUnitLabel ?? null,
              date: listing.lastObservedAt ? new Date(listing.lastObservedAt).toISOString().slice(0, 10) : '',
              verified: listing.lastVerified,
              brandDeclared: listing.lastSource === 'brand',
              stale: isStale(listing.store.channel.kind, listing.lastObservedAt ? new Date(listing.lastObservedAt) : null, now),
            };
          }),
      )
      .filter(rowFilter)
      .sort((a, b) => (a.perUnit ?? a.price) - (b.perUnit ?? b.price));

    // The headline offer is the cheapest per unit, preferring verified prices.
    const verifiedRows = prices.filter((p) => p.verified);
    const best = (verifiedRows.length ? verifiedRows : prices)[0];
    const sameVariant = best ? prices.filter((p) => p.variantId === best.variantId) : [];

    return {
      id: product.id,
      slug: product.slug,
      name: product.name,
      brand: product.brand.name,
      category: product.category.name,
      channel: best?.channel ?? '',
      store: best?.store ?? '',
      unit: product.variants?.[0]?.unit?.code ?? 'pcs',
      bestVariant: best?.variant ?? '',
      currentPrice: best?.price ?? 0,
      originalPrice: sameVariant.length ? Math.max(...sameVariant.map((p) => p.price)) : 0,
      bestPerUnit: best?.perUnit ?? null,
      perUnitLabel: best?.perUnitLabel ?? null,
      verified: verifiedRows.length > 0,
      variants: (product.variants ?? []).map((v) => ({ id: v.id, label: v.label })),
      prices,
    };
  }
}
