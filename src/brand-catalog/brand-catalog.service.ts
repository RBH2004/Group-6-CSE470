import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository, type EntityManager } from 'typeorm';
import type { BrandContext } from '../brand-access/brand-context.js';
import { PlanService } from '../brand-access/plan.service.js';
import { parseCsv } from '../common/csv.js';
import { REQUIRED_FEED_COLUMNS, validateFeedRow, type FeedLookups } from '../common/price-feed-rules.js';
import { ComplianceService } from '../compliance/compliance.service.js';
import { AuditService } from '../audit/audit.service.js';
import { Category, Channel, Listing, Product, ProductVariant, Store, Unit } from '../entities/catalog.entities.js';
import { OfficialPrice, PriceFeedUpload, type FeedRowReport } from '../entities/intelligence.entities.js';
import { ObservationSource, PriceObservation } from '../entities/price-observation.entity.js';
import type { CreateBrandProductDto, UpdateVariantDto, UploadCsvDto, VariantDto } from './dto/brand-catalog.dto.js';

const slugify = (text: string) => text.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

/**
 * B2 – the brand's own catalog and its official price feed.
 *  - Products and variants with SKU, GTIN and MSRP.
 *  - CSV upload (sku, channel, store, price): every row is validated; valid rows import,
 *    invalid rows are listed with the reason. One OfficialPrice per listing, so uploading
 *    the same file again UPDATES rows instead of duplicating them.
 *  - Imported prices are verified PriceObservations with source "brand", which customers
 *    see labelled "Brand-declared" (C1). After an upload the MAP scan (B4) runs.
 */
@Injectable()
export class BrandCatalogService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(Product) private readonly products: Repository<Product>,
    @InjectRepository(ProductVariant) private readonly variants: Repository<ProductVariant>,
    @InjectRepository(Category) private readonly categories: Repository<Category>,
    @InjectRepository(Unit) private readonly units: Repository<Unit>,
    @InjectRepository(Channel) private readonly channels: Repository<Channel>,
    @InjectRepository(Store) private readonly stores: Repository<Store>,
    @InjectRepository(PriceFeedUpload) private readonly uploads: Repository<PriceFeedUpload>,
    @InjectRepository(OfficialPrice) private readonly officialPrices: Repository<OfficialPrice>,
    private readonly plans: PlanService,
    private readonly compliance: ComplianceService,
    /** P8 audit trail (optional so unit tests can build the service without it). */
    @Optional() private readonly audit?: AuditService,
  ) {}

  async catalog(ctx: BrandContext) {
    const products = await this.products.find({
      where: { brandId: ctx.brandId },
      relations: { category: true, variants: { unit: true, listings: true } },
      order: { name: 'ASC' },
    });
    const official = await this.officialPrices.find({ where: { brandId: ctx.brandId } });
    const officialListingIds = new Set(official.map((o) => o.listingId));
    return {
      products: products.map((p) => ({
        id: p.id,
        name: p.name,
        slug: p.slug,
        category: p.category.name,
        variants: [...p.variants]
          .sort((a, b) => a.id - b.id)
          .map((v) => ({
            id: v.id,
            label: v.label,
            quantity: v.quantity,
            unit: v.unit.code,
            sku: v.sku,
            gtin: v.gtin,
            msrp: v.msrp,
            listings: v.listings.length,
            officialPrices: v.listings.filter((l) => officialListingIds.has(l.id)).length,
          })),
      })),
      categories: (await this.categories.find({ where: { active: true }, order: { name: 'ASC' } })).map((c) => ({ id: c.id, name: c.name })),
      units: (await this.units.find({ where: { active: true } })).map((u) => u.code),
      channels: (await this.channels.find({ where: { active: true }, order: { name: 'ASC' } })).map((c) => c.name),
      stores: (await this.stores.find({ where: { active: true }, relations: { channel: true }, order: { name: 'ASC' } })).map((s) => ({ name: s.name, channel: s.channel.name, own: s.brandId === ctx.brandId })),
    };
  }

  async createProduct(ctx: BrandContext, dto: CreateBrandProductDto) {
    if (!(await this.categories.existsBy({ id: dto.categoryId, active: true }))) throw new BadRequestException('Choose an active category from the master data.');
    const name = dto.name.trim().toLowerCase().startsWith(ctx.brandName.toLowerCase()) ? dto.name.trim() : `${ctx.brandName} ${dto.name.trim()}`;
    let slug = slugify(name);
    if (await this.products.existsBy({ slug })) slug = `${slug}-${Date.now().toString(36)}`;
    return this.dataSource.transaction(async (manager) => {
      const product = await manager.save(manager.create(Product, { name, slug, description: dto.description?.trim() || null, brandId: ctx.brandId, categoryId: dto.categoryId }));
      const variant = await this.saveVariant(manager, product.id, dto.variant);
      return { success: true, product: { id: product.id, name: product.name, slug }, variantId: variant.id };
    });
  }

  async addVariant(ctx: BrandContext, productId: number, dto: VariantDto) {
    const product = await this.products.findOneBy({ id: productId, brandId: ctx.brandId });
    if (!product) throw new NotFoundException('Product not found in your catalog.');
    const variant = await this.saveVariant(this.dataSource.manager, product.id, dto);
    return { success: true, variantId: variant.id };
  }

  async updateVariant(ctx: BrandContext, variantId: number, dto: UpdateVariantDto) {
    const variant = await this.variants.findOne({ where: { id: variantId }, relations: { product: true } });
    if (!variant || variant.product.brandId !== ctx.brandId) throw new NotFoundException('Variant not found in your catalog.');
    if (dto.label !== undefined) variant.label = dto.label.trim();
    if (dto.sku !== undefined) {
      const sku = dto.sku.trim().toUpperCase() || null;
      const other = sku ? await this.variants.findOneBy({ sku }) : null;
      if (other && other.id !== variant.id) throw new ConflictException(`SKU ${sku} is already used by another variant.`);
      variant.sku = sku;
    }
    if (dto.gtin !== undefined) variant.gtin = dto.gtin.trim() || null;
    if (dto.msrp !== undefined) variant.msrp = dto.msrp === 0 ? null : dto.msrp;
    await this.variants.save(variant);
    return { success: true };
  }

  /** Validates every row, imports the valid ones in one transaction and stores the report. */
  async uploadFeed(ctx: BrandContext, dto: UploadCsvDto, now: Date = new Date()) {
    const parsed = parseCsv(dto.csv);
    await this.plans.assertUploadAllowed(ctx.brandId, Buffer.byteLength(dto.csv, 'utf8'), parsed.rows.length);
    const missing = REQUIRED_FEED_COLUMNS.filter((c) => !parsed.headers.includes(c));
    if (missing.length) throw new BadRequestException(`The CSV is missing column(s): ${missing.join(', ')}. Expected: sku, channel, store, price.`);
    if (parsed.rows.length === 0) throw new BadRequestException('The CSV has no data rows.');

    const lookups = await this.lookups(ctx.brandId);
    const report: FeedRowReport[] = [];
    const accepted: Array<{ line: number; sku: string; variantId: number; storeId: number; price: number }> = [];
    const seen = new Map<string, number>();
    for (const row of parsed.rows) {
      const result = validateFeedRow(row.values, lookups);
      const sku = (row.values.sku ?? '').toUpperCase();
      if (!result.ok) {
        report.push({ line: row.line, sku, status: 'rejected', reason: result.reason });
        continue;
      }
      const key = `${result.variantId}:${result.storeId}`;
      if (seen.has(key)) {
        report.push({ line: row.line, sku, status: 'rejected', reason: `Duplicate of line ${seen.get(key)} (same SKU and store)` });
        continue;
      }
      seen.set(key, row.line);
      accepted.push({ line: row.line, sku: result.sku, variantId: result.variantId, storeId: result.storeId, price: result.price });
    }

    const upload = await this.dataSource.transaction(async (manager) => {
      const saved = await manager.save(
        manager.create(PriceFeedUpload, { brandId: ctx.brandId, uploadedById: ctx.userId, fileName: dto.fileName, totalRows: parsed.rows.length, importedRows: 0, updatedRows: 0, rejectedRows: 0, report: [] }),
      );
      for (const row of accepted) {
        const status = await this.applyOfficialPrice(manager, ctx.brandId, saved.id, row.variantId, row.storeId, row.price, now);
        report.push({ line: row.line, sku: row.sku, status });
      }
      report.sort((a, b) => a.line - b.line);
      saved.report = report;
      saved.importedRows = report.filter((r) => r.status === 'imported').length;
      saved.updatedRows = report.filter((r) => r.status === 'updated' || r.status === 'unchanged').length;
      saved.rejectedRows = report.filter((r) => r.status === 'rejected').length;
      const done = await manager.save(saved);
      await this.audit?.record(
        {
          action: 'price_feed.uploaded',
          entityType: 'price_feed',
          entityId: done.id,
          actor: { id: ctx.userId, role: 'brand_admin' },
          summary: `${ctx.brandName} uploaded ${dto.fileName}: ${done.importedRows} imported, ${done.updatedRows} updated, ${done.rejectedRows} rejected`,
          details: { brandId: ctx.brandId, totalRows: done.totalRows },
        },
        manager,
      );
      return done;
    });

    const scan = accepted.length ? await this.compliance.scan(ctx.brandId) : null;
    return { success: true, upload: this.toUploadView(upload), report, mapScan: scan };
  }

  async uploadHistory(ctx: BrandContext) {
    const rows = await this.uploads.find({ where: { brandId: ctx.brandId }, order: { createdAt: 'DESC' }, take: 20 });
    return rows.map((u) => this.toUploadView(u));
  }

  async uploadReport(ctx: BrandContext, id: number) {
    const upload = await this.uploads.findOneBy({ id, brandId: ctx.brandId });
    if (!upload) throw new NotFoundException('Upload not found.');
    return { upload: this.toUploadView(upload), report: upload.report };
  }

  async officialPriceList(ctx: BrandContext) {
    const rows = await this.officialPrices.find({
      where: { brandId: ctx.brandId },
      relations: { listing: { variant: { product: true }, store: { channel: true } } },
      order: { updatedAt: 'DESC' },
    });
    return rows.map((o) => ({
      id: o.id,
      productName: o.listing.variant.product.name,
      variant: o.listing.variant.label,
      sku: o.listing.variant.sku,
      store: o.listing.store.name,
      channel: o.listing.store.channel.name,
      price: o.price,
      updatedAt: o.updatedAt,
    }));
  }

  /** A ready-to-edit CSV with the brand's SKUs and its own website store. */
  async template(ctx: BrandContext) {
    const variants = await this.variants.find({ where: { product: { brandId: ctx.brandId } }, take: 5, order: { id: 'ASC' } });
    const lines = ['sku,channel,store,price'];
    for (const v of variants.filter((x) => x.sku)) {
      lines.push(`${v.sku},brand website,,${Math.round((v.msrp ?? 1000) * 0.98)}`);
      lines.push(`${v.sku},online marketplace,Daraz,${Math.round((v.msrp ?? 1000) * 0.97)}`);
    }
    lines.push('UNKNOWN-SKU,online marketplace,Daraz,1000');
    lines.push(`${variants.find((x) => x.sku)?.sku ?? 'SKU-1'},online marketplace,Daraz,-50`);
    return lines.join('\n');
  }

  // ---------- helpers ----------

  private async saveVariant(manager: EntityManager, productId: number, dto: VariantDto) {
    const unit = await manager.findOneBy(Unit, { code: dto.unit, active: true });
    if (!unit) throw new BadRequestException(`Unknown or inactive unit "${dto.unit}".`);
    const sku = dto.sku?.trim().toUpperCase() || null;
    if (sku && (await manager.existsBy(ProductVariant, { sku }))) throw new ConflictException(`SKU ${sku} is already used.`);
    return manager.save(manager.create(ProductVariant, { productId, label: dto.label.trim(), quantity: dto.quantity, unitId: unit.id, sku, gtin: dto.gtin || null, msrp: dto.msrp ?? null }));
  }

  private async lookups(brandId: number): Promise<FeedLookups> {
    const [variants, channels, stores] = await Promise.all([
      this.variants.find({ where: { product: { brandId } } }),
      this.channels.find({ where: { active: true } }),
      this.stores.find({ where: { active: true }, relations: { channel: true } }),
    ]);
    return {
      skus: new Map(variants.filter((v) => v.sku).map((v) => [v.sku!.toUpperCase(), v.id])),
      channels: new Set(channels.map((c) => c.name.toLowerCase())),
      stores: new Map(stores.map((s) => [s.name.toLowerCase(), { id: s.id, channel: s.channel.name.toLowerCase() }])),
      brandStoreId: stores.find((s) => s.brandId === brandId)?.id ?? null,
    };
  }

  /** Upserts the OfficialPrice and today's brand observation; refreshes the listing's cached price. */
  private async applyOfficialPrice(manager: EntityManager, brandId: number, uploadId: number, variantId: number, storeId: number, price: number, now: Date): Promise<FeedRowReport['status']> {
    let listing = await manager.findOneBy(Listing, { variantId, storeId });
    if (!listing) listing = await manager.save(manager.create(Listing, { variantId, storeId }));

    const existing = await manager.findOneBy(OfficialPrice, { listingId: listing.id });
    let status: FeedRowReport['status'];
    if (!existing) {
      await manager.save(manager.create(OfficialPrice, { brandId, listingId: listing.id, price, uploadId }));
      status = 'imported';
    } else {
      status = existing.price === price ? 'unchanged' : 'updated';
      existing.price = price;
      existing.uploadId = uploadId;
      await manager.save(existing);
    }

    // One brand observation per listing per day: re-uploading the same day updates it.
    const dayStart = new Date(now);
    dayStart.setHours(0, 0, 0, 0);
    const todays = await manager
      .getRepository(PriceObservation)
      .createQueryBuilder('o')
      .where('o.listingId = :id AND o.source = :source AND o.observedAt >= :dayStart', { id: listing.id, source: ObservationSource.Brand, dayStart })
      .getOne();
    if (todays) {
      todays.price = price;
      todays.observedAt = now;
      await manager.save(todays);
    } else {
      await manager.save(manager.create(PriceObservation, { listingId: listing.id, price, observedAt: now, verified: true, source: ObservationSource.Brand }));
    }

    listing.currentPrice = price;
    listing.lastObservedAt = now;
    listing.lastVerified = true;
    listing.lastSource = ObservationSource.Brand;
    await manager.save(listing);
    return status;
  }

  private toUploadView(u: PriceFeedUpload) {
    return { id: u.id, fileName: u.fileName, totalRows: u.totalRows, importedRows: u.importedRows, updatedRows: u.updatedRows, rejectedRows: u.rejectedRows, createdAt: u.createdAt };
  }
}

