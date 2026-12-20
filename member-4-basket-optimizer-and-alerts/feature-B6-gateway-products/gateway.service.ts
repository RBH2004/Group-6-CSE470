import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'node:crypto';
import { DataSource, In, Repository } from 'typeorm';
import type { BrandContext } from '../brand-access/brand-context.js';
import { PlanService } from '../brand-access/plan.service.js';
import { parseCsv } from '../common/csv.js';
import { computeGatewayScores, isSha256Hex } from '../common/gateway-score.js';
import { businessRules } from '../common/rules.config.js';
import { Product, ProductVariant } from '../entities/catalog.entities.js';
import { OrderRecord, OrderUpload } from '../entities/intelligence.entities.js';
import type { UploadCsvDto } from '../brand-catalog/dto/brand-catalog.dto.js';

const REQUIRED = ['customer_id', 'sku', 'date', 'amount'];

/**
 * Customer ids arrive already hashed by the brand (SHA-256). We hash them AGAIN with a
 * server-side secret ("pepper") before saving, so even the brand's own hashes are never stored.
 */
export function storageHash(customerId: string): string {
  const pepper = process.env.HASH_PEPPER ?? 'brandtruth-demo-pepper';
  return createHash('sha256').update(`${pepper}:${customerId.trim().toLowerCase()}`).digest('hex');
}

/**
 * B6 – gateway product identification from the brand's anonymized order history.
 * CSV columns: customer_id (SHA-256), sku, date (YYYY-MM-DD), amount, quantity (optional).
 * Rows are validated one by one; the score is computed by the pure computeGatewayScores rule.
 */
@Injectable()
export class GatewayService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(OrderUpload) private readonly uploads: Repository<OrderUpload>,
    @InjectRepository(OrderRecord) private readonly records: Repository<OrderRecord>,
    @InjectRepository(ProductVariant) private readonly variants: Repository<ProductVariant>,
    @InjectRepository(Product) private readonly products: Repository<Product>,
    private readonly plans: PlanService,
  ) {}

  async upload(ctx: BrandContext, dto: UploadCsvDto, now: Date = new Date()) {
    const parsed = parseCsv(dto.csv);
    await this.plans.assertUploadAllowed(ctx.brandId, Buffer.byteLength(dto.csv, 'utf8'), parsed.rows.length);
    const missing = REQUIRED.filter((c) => !parsed.headers.includes(c));
    if (missing.length) throw new BadRequestException(`The CSV is missing column(s): ${missing.join(', ')}. Expected: customer_id, sku, date, amount[, quantity].`);
    if (parsed.rows.length === 0) throw new BadRequestException('The CSV has no data rows.');

    const variants = await this.variants.find({ where: { product: { brandId: ctx.brandId } } });
    const productBySku = new Map(variants.filter((v) => v.sku).map((v) => [v.sku!.toUpperCase(), v.productId]));
    const report: Array<{ line: number; reason: string }> = [];
    const good: Array<Omit<OrderRecord, 'id' | 'uploadId' | 'upload' | 'product'>> = [];

    for (const { line, values } of parsed.rows) {
      const customer = values.customer_id ?? '';
      const productId = productBySku.get((values.sku ?? '').trim().toUpperCase());
      const date = new Date(`${(values.date ?? '').trim()}T00:00:00Z`);
      const amount = Number((values.amount ?? '').replace(/[,৳\s]/g, ''));
      const quantity = values.quantity ? Number(values.quantity) : 1;
      const reason = !customer
        ? 'Missing customer_id'
        : !isSha256Hex(customer)
          ? 'customer_id must be a SHA-256 hash (64 hex characters), never a raw id, email or phone'
          : !values.sku
            ? 'Missing SKU'
            : productId === undefined
              ? `Unknown SKU "${values.sku}" (not in your catalog)`
              : !/^\d{4}-\d{2}-\d{2}$/.test((values.date ?? '').trim()) || Number.isNaN(date.getTime())
                ? `Date "${values.date}" must be YYYY-MM-DD`
                : date.getTime() > now.getTime()
                  ? 'Date is in the future'
                  : !Number.isFinite(amount) || amount <= 0
                    ? 'Amount must be a positive number'
                    : !Number.isInteger(quantity) || quantity < 1
                      ? 'Quantity must be a whole number of at least 1'
                      : null;
      if (reason) report.push({ line, reason });
      else good.push({ brandId: ctx.brandId, customerHash: storageHash(customer), productId: productId!, orderDate: date, amount, quantity });
    }

    const upload = await this.dataSource.transaction(async (manager) => {
      const saved = await manager.save(manager.create(OrderUpload, { brandId: ctx.brandId, uploadedById: ctx.userId, fileName: dto.fileName, acceptedRows: good.length, rejectedRows: report.length, report }));
      for (let i = 0; i < good.length; i += 300) {
        await manager.insert(OrderRecord, good.slice(i, i + 300).map((r) => ({ ...r, uploadId: saved.id })));
      }
      return saved;
    });
    return { success: true, upload: this.toUploadView(upload), rejected: report };
  }

  async uploadsList(ctx: BrandContext) {
    const rows = await this.uploads.find({ where: { brandId: ctx.brandId }, order: { createdAt: 'DESC' } });
    return rows.map((u) => this.toUploadView(u));
  }

  async deleteUpload(ctx: BrandContext, id: number) {
    const result = await this.uploads.delete({ id, brandId: ctx.brandId });
    if (!result.affected) throw new NotFoundException('Upload not found.');
    return { success: true };
  }

  /** Top-10 gateway products over all of the brand's uploaded orders (or one upload). */
  async scores(ctx: BrandContext, uploadId?: number) {
    const rows = await this.records.find({ where: { brandId: ctx.brandId, ...(uploadId ? { uploadId } : {}) }, order: { id: 'ASC' } });
    const ranked = computeGatewayScores(rows.map((r) => ({ customer: r.customerHash, productId: r.productId, date: r.orderDate, amount: r.amount })));
    const ids = [...new Set(ranked.flatMap((r) => [r.productId, ...r.paths.map((p) => p.toProductId)]))];
    const names = new Map((await this.products.findBy({ id: In(ids.length ? ids : [0]) })).map((p) => [p.id, p.name]));
    const dates = rows.map((r) => r.orderDate.getTime());
    return {
      summary: {
        orders: rows.length,
        customers: new Set(rows.map((r) => r.customerHash)).size,
        from: dates.length ? new Date(Math.min(...dates)).toISOString().slice(0, 10) : null,
        to: dates.length ? new Date(Math.max(...dates)).toISOString().slice(0, 10) : null,
        repeatWindowDays: businessRules.gatewayRepeatWindowDays,
      },
      top: ranked.slice(0, businessRules.gatewayTopN).map((r, index) => ({
        rank: index + 1,
        ...r,
        productName: names.get(r.productId) ?? `#${r.productId}`,
        paths: r.paths.map((p) => ({ ...p, toProductName: names.get(p.toProductId) ?? `#${p.toProductId}` })),
      })),
    };
  }

  /** A small valid example file using the brand's SKUs, with already-hashed customer ids. */
  async sampleCsv(ctx: BrandContext) {
    const skus = (await this.variants.find({ where: { product: { brandId: ctx.brandId } }, order: { id: 'ASC' }, take: 4 })).map((v) => v.sku).filter(Boolean) as string[];
    const hash = (s: string) => createHash('sha256').update(s).digest('hex');
    const lines = ['customer_id,sku,date,amount,quantity'];
    const base = Date.UTC(2026, 8, 1);
    for (let c = 1; c <= 6; c += 1) {
      const id = hash(`customer-${c}@example.com`);
      lines.push(`${id},${skus[0] ?? 'SKU-1'},${new Date(base + c * 86_400_000).toISOString().slice(0, 10)},${15000 + c * 100},1`);
      if (c % 2 === 0) lines.push(`${id},${skus[1] ?? skus[0] ?? 'SKU-2'},${new Date(base + (c + 20) * 86_400_000).toISOString().slice(0, 10)},${25000 + c * 100},1`);
    }
    lines.push(`nabila@example.com,${skus[0] ?? 'SKU-1'},2026-09-05,15000,1`);
    return lines.join('\n');
  }

  private toUploadView(u: OrderUpload) {
    return { id: u.id, fileName: u.fileName, acceptedRows: u.acceptedRows, rejectedRows: u.rejectedRows, createdAt: u.createdAt };
  }
}
