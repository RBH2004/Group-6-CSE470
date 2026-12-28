import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import type { SessionUser } from '../auth/session-user.js';
import { parseCsv } from '../common/csv.js';
import { evaluatePairs, findBestMatch, similarity, type BestMatch, type CatalogEntry } from '../common/matching-rules.js';
import { PriceNormalizationService } from '../common/price-normalization.service.js';
import { businessRules } from '../common/rules.config.js';
import { Brand, Category, Listing, Product, ProductVariant, Store, Unit } from '../entities/catalog.entities.js';
import { FlagKind, FlagStatus, ModerationFlag } from '../entities/community.entities.js';
import { MatchCandidate, MatchStatus } from '../entities/governance.entities.js';
import { ObservationSource, PriceObservation } from '../entities/price-observation.entity.js';
import { MlClient } from '../ml/ml.client.js';
import type { ImportListingsDto, ListingRowDto, PreviewMatchDto } from './dto/matching.dto.js';

const slugify = (text: string) => text.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

export interface ImportRowResult {
  line: number;
  title: string;
  status: 'auto_matched' | 'pending_review' | 'new_product' | 'rejected';
  message: string;
  candidateId?: number;
  score?: number | null;
  product?: string | null;
}

/**
 * P1 – cross-catalog product matching.
 * A store listing (from an admin's listing import) is linked to one canonical product:
 * GTIN first, then text similarity (Python service, TypeScript fallback). Clear matches are
 * linked automatically, unclear ones (0.60–0.85) go to the moderation queue, and listings
 * that match nothing become new products.
 */
@Injectable()
export class MatchingService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly normalization: PriceNormalizationService,
    @Optional() private readonly ml?: MlClient,
    @Optional() private readonly audit?: AuditService,
  ) {}

  /** Every variant as "brand + product + pack" text, the thing incoming titles are compared with. */
  async catalogEntries(manager: EntityManager = this.dataSource.manager): Promise<CatalogEntry[]> {
    const variants = await manager.find(ProductVariant, { relations: { product: { brand: true } } });
    return variants.map((v) => ({
      variantId: v.id,
      productId: v.productId,
      title: ['Standard', 'Pack'].includes(v.label) ? v.product.name : `${v.product.name} ${v.label}`,
      brand: v.product.brand.name,
      gtin: v.gtin,
    }));
  }

  /** Python first (same algorithm), TypeScript fallback. */
  async score(incoming: { title: string; brand?: string | null; gtin?: string | null }, catalog: CatalogEntry[]): Promise<BestMatch & { engine: 'ml' | 'rules' }> {
    const ml = await this.ml?.post<{ results: Array<{ variantId: number | null; method: BestMatch['method']; decision: BestMatch['decision']; breakdown: BestMatch['breakdown'] }> }>(
      '/api/match',
      { items: [incoming], catalog },
      4000,
    );
    const result = ml?.results?.[0];
    if (result && result.decision) {
      return { entry: catalog.find((c) => c.variantId === result.variantId) ?? null, method: result.method, decision: result.decision, breakdown: result.breakdown, engine: 'ml' };
    }
    return { ...findBestMatch(incoming, catalog), engine: 'rules' };
  }

  /** Try a title without saving anything: best match plus the next closest products. */
  async preview(dto: PreviewMatchDto) {
    const catalog = await this.catalogEntries();
    const best = await this.score(dto, catalog);
    const alternatives = catalog
      .map((entry) => ({ entry, breakdown: similarity(dto, { title: entry.title, brand: entry.brand }) }))
      .sort((a, b) => b.breakdown.score - a.breakdown.score)
      .slice(0, 4)
      .map((a) => ({ variantId: a.entry.variantId, title: a.entry.title, brand: a.entry.brand, score: a.breakdown.score }));
    return {
      decision: best.decision,
      method: best.method,
      engine: best.engine,
      score: best.breakdown?.score ?? null,
      breakdown: best.breakdown,
      match: best.entry ? { variantId: best.entry.variantId, title: best.entry.title, brand: best.entry.brand } : null,
      alternatives,
      thresholds: { auto: businessRules.matchAutoThreshold, review: businessRules.matchReviewThreshold },
    };
  }

  /** Imports store listings (rows or CSV). Each row ends auto-matched, in review, as a new product, or rejected. */
  async importListings(user: SessionUser, dto: ImportListingsDto) {
    const rows = dto.rows?.length ? dto.rows.map((row, i) => ({ line: i + 1, row })) : this.rowsFromCsv(dto.csv ?? '');
    if (rows.length === 0) throw new BadRequestException('Send at least one listing (rows or a CSV with title, brand, gtin, category, pack, store, price).');
    const catalog = await this.catalogEntries();
    const stores = await this.dataSource.getRepository(Store).find();
    const results: ImportRowResult[] = [];

    for (const { line, row } of rows) {
      const store = stores.find((s) => s.name.toLowerCase() === row.store.trim().toLowerCase());
      if (!store) {
        results.push({ line, title: row.title, status: 'rejected', message: `Unknown store "${row.store}" (use a store from master data).` });
        continue;
      }
      if (!store.active) {
        results.push({ line, title: row.title, status: 'rejected', message: `${store.name} is deactivated.` });
        continue;
      }
      const best = await this.score(row, catalog);
      const result = await this.dataSource.transaction(async (manager) => {
        const candidate = await manager.save(
          manager.create(MatchCandidate, {
            source: 'listing_import',
            rawTitle: row.title.trim(),
            rawBrand: row.brand?.trim() || null,
            rawGtin: row.gtin || null,
            rawCategory: row.category?.trim() || null,
            rawPack: row.pack?.trim() || null,
            storeId: store.id,
            price: row.price ?? null,
            suggestedVariantId: best.entry?.variantId ?? null,
            score: best.breakdown?.score ?? null,
            method: best.method,
            breakdown: best.breakdown ? { ...best.breakdown } : null,
            engine: best.engine,
            status: MatchStatus.PendingReview,
            importedById: user.id,
          }),
        );
        return this.applyDecision(manager, user, candidate, best, line);
      });
      if (result.status === 'new_product' && result.candidateId) {
        // The catalog grew: later rows in the same file can match the new product.
        const created = await this.dataSource.getRepository(MatchCandidate).findOneBy({ id: result.candidateId });
        if (created?.resultVariantId) catalog.push(...(await this.catalogEntries()).filter((c) => c.variantId === created.resultVariantId));
      }
      results.push(result);
    }

    const count = (status: ImportRowResult['status']) => results.filter((r) => r.status === status).length;
    const summary = { total: results.length, autoMatched: count('auto_matched'), pendingReview: count('pending_review'), newProducts: count('new_product'), rejected: count('rejected') };
    await this.audit?.record({ action: 'listing_import.completed', entityType: 'match_import', actor: { id: user.id, role: user.role }, summary: `Listing import: ${JSON.stringify(summary)}`, details: summary });
    return { summary, results };
  }

  private async applyDecision(manager: EntityManager, user: SessionUser, candidate: MatchCandidate, best: BestMatch, line: number): Promise<ImportRowResult> {
    const base = { line, title: candidate.rawTitle, candidateId: candidate.id, score: candidate.score };
    if (best.decision === 'auto' && best.entry) {
      await this.link(manager, candidate, best.entry.variantId, MatchStatus.AutoMatched, null);
      return { ...base, status: 'auto_matched', product: best.entry.title, message: best.method === 'gtin' ? 'Exact GTIN match.' : `Similarity ${candidate.score} ≥ ${businessRules.matchAutoThreshold}.` };
    }
    if (best.decision === 'review' && best.entry) {
      await manager.save(
        manager.create(ModerationFlag, {
          kind: FlagKind.Match,
          severity: 1,
          matchCandidateId: candidate.id,
          reason: `Unclear match (similarity ${candidate.score}) between "${candidate.rawTitle}" and "${best.entry.title}".`,
          status: FlagStatus.Open,
          details: { score: candidate.score, suggested: best.entry.title },
        }),
      );
      return { ...base, status: 'pending_review', product: best.entry.title, message: `Similarity ${candidate.score} is between ${businessRules.matchReviewThreshold} and ${businessRules.matchAutoThreshold}: sent to a moderator.` };
    }
    try {
      const variantId = await this.createProduct(manager, candidate);
      await this.link(manager, candidate, variantId, MatchStatus.NewProduct, null);
      return { ...base, status: 'new_product', product: candidate.rawTitle, message: `No product scored ≥ ${businessRules.matchReviewThreshold}: created as a new product.` };
    } catch (error) {
      candidate.status = MatchStatus.Rejected;
      await manager.save(candidate);
      return { ...base, status: 'rejected', message: (error as Error).message };
    }
  }

  /** P6: a moderator settles an unclear match. Runs inside the console's transaction. */
  async resolve(manager: EntityManager, moderator: SessionUser, candidateId: number, decision: 'link' | 'new_product' | 'reject', variantId?: number) {
    const candidate = await manager.findOneBy(MatchCandidate, { id: candidateId });
    if (!candidate) throw new NotFoundException('Match candidate not found.');
    if (candidate.status !== MatchStatus.PendingReview) throw new BadRequestException(`This listing is already ${candidate.status.replace('_', ' ')}.`);
    if (decision === 'link') {
      const target = variantId ?? candidate.suggestedVariantId;
      if (!target || !(await manager.existsBy(ProductVariant, { id: target }))) throw new BadRequestException('Choose the catalog variant to link this listing to.');
      await this.link(manager, candidate, target, MatchStatus.Linked, moderator.id);
      return `Listing linked to variant #${target}.`;
    }
    if (decision === 'new_product') {
      const created = await this.createProduct(manager, candidate);
      await this.link(manager, candidate, created, MatchStatus.NewProduct, moderator.id);
      return `Created a new product for "${candidate.rawTitle}".`;
    }
    candidate.status = MatchStatus.Rejected;
    candidate.decidedById = moderator.id;
    candidate.decidedAt = new Date();
    await manager.save(candidate);
    return 'Listing rejected.';
  }

  /** Creates (or reuses) the listing for variant × store and records the imported price as unverified. */
  private async link(manager: EntityManager, candidate: MatchCandidate, variantId: number, status: MatchStatus, decidedById: number | null) {
    let listingId: number | null = null;
    if (candidate.storeId) {
      let listing = await manager.findOneBy(Listing, { variantId, storeId: candidate.storeId });
      if (!listing) listing = await manager.save(manager.create(Listing, { variantId, storeId: candidate.storeId }));
      if (candidate.price) {
        const observedAt = new Date();
        await manager.save(manager.create(PriceObservation, { listingId: listing.id, price: candidate.price, observedAt, verified: false, source: ObservationSource.Import }));
        // Only fill an empty listing: an imported (unverified) price never hides a verified one.
        if (listing.currentPrice === null) {
          Object.assign(listing, { currentPrice: candidate.price, lastObservedAt: observedAt, lastVerified: false, lastSource: ObservationSource.Import });
          await manager.save(listing);
        }
      }
      listingId = listing.id;
    }
    Object.assign(candidate, { status, resultVariantId: variantId, listingId, decidedById, decidedAt: decidedById ? new Date() : null });
    await manager.save(candidate);
    await this.audit?.record(
      {
        action: 'match.linked',
        entityType: 'match_candidate',
        entityId: candidate.id,
        actor: decidedById ? { id: decidedById } : null,
        summary: `"${candidate.rawTitle}" ${status.replace('_', ' ')} → variant #${variantId}${listingId ? ` (listing #${listingId})` : ''}.`,
        details: { status, variantId, listingId, score: candidate.score, method: candidate.method },
      },
      manager,
    );
  }

  /** New canonical product from the listing: needs a category (master data) and a brand. */
  private async createProduct(manager: EntityManager, candidate: MatchCandidate): Promise<number> {
    if (!candidate.rawCategory) throw new BadRequestException('No catalog match. Add a category so it can be created as a new product.');
    const category = await manager.findOne(Category, { where: { name: candidate.rawCategory } });
    if (!category || !category.active) throw new BadRequestException(`Unknown category "${candidate.rawCategory}" (use a category from master data).`);
    if (!candidate.rawBrand) throw new BadRequestException('No catalog match. Add a brand so it can be created as a new product.');

    let brand = await manager.findOne(Brand, { where: { name: candidate.rawBrand } });
    if (!brand) brand = await manager.save(manager.create(Brand, { name: candidate.rawBrand }));

    const pack = candidate.rawPack ? this.normalization.parsePack(candidate.rawPack) : null;
    const unitCode = pack?.unit ?? 'pcs';
    const unit = await manager.findOne(Unit, { where: { code: unitCode } });
    if (!unit || !unit.active) throw new BadRequestException(`Unit "${unitCode}" is not in master data.`);

    const name = candidate.rawTitle.toLowerCase().startsWith(brand.name.toLowerCase()) ? candidate.rawTitle : `${brand.name} ${candidate.rawTitle}`;
    let slug = slugify(name);
    if (await manager.existsBy(Product, { slug })) slug = `${slug}-${candidate.id}`;
    const product = await manager.save(manager.create(Product, { name: name.slice(0, 140), slug, description: `${name} (added from a store listing import).`, brandId: brand.id, categoryId: category.id }));
    const variant = await manager.save(
      manager.create(ProductVariant, {
        productId: product.id,
        label: candidate.rawPack ?? 'Standard',
        quantity: pack ? pack.count * pack.amount : 1,
        unitId: unit.id,
        gtin: candidate.rawGtin,
      }),
    );
    return variant.id;
  }

  async list(status?: MatchStatus) {
    const rows = await this.dataSource.getRepository(MatchCandidate).find({
      where: status ? { status } : {},
      relations: { store: true, suggestedVariant: { product: true } },
      order: { id: 'DESC' },
      take: 200,
    });
    const resultIds = [...new Set(rows.map((r) => r.resultVariantId).filter((id): id is number => id !== null))];
    const results = resultIds.length ? await this.dataSource.getRepository(ProductVariant).find({ where: resultIds.map((id) => ({ id })), relations: { product: true } }) : [];
    const label = (v?: ProductVariant | null) => (v ? `${v.product.name}${['Standard', 'Pack'].includes(v.label) ? '' : ` ${v.label}`}` : null);
    return rows.map((r) => ({
      id: r.id,
      title: r.rawTitle,
      brand: r.rawBrand,
      gtin: r.rawGtin,
      store: r.store?.name ?? null,
      price: r.price,
      score: r.score,
      method: r.method,
      engine: r.engine,
      breakdown: r.breakdown,
      status: r.status,
      suggested: r.suggestedVariant ? { variantId: r.suggestedVariant.id, title: label(r.suggestedVariant) } : null,
      result: r.resultVariantId ? { variantId: r.resultVariantId, title: label(results.find((v) => v.id === r.resultVariantId)) } : null,
      createdAt: r.createdAt,
    }));
  }

  /** Precision on the labelled pairs, measured by both engines. */
  async evaluation() {
    const pairs = this.loadPairs();
    const python = await this.ml?.get<Record<string, unknown>>('/api/match/evaluation');
    return { typescript: evaluatePairs(pairs), python: python ?? null, minimumPairs: businessRules.matchMinTestPairs, thresholds: { auto: businessRules.matchAutoThreshold, review: businessRules.matchReviewThreshold } };
  }

  loadPairs() {
    const text = readFileSync(join(process.cwd(), 'python-service', 'data', 'match_pairs.csv'), 'utf8');
    return parseCsv(text).rows.map(({ values }) => ({
      left: { title: values.left_title, brand: values.left_brand || null },
      right: { title: values.right_title, brand: values.right_brand || null },
      isMatch: values.is_match.trim() === '1',
    }));
  }

  private rowsFromCsv(text: string): Array<{ line: number; row: ListingRowDto }> {
    if (!text.trim()) return [];
    const parsed = parseCsv(text);
    for (const needed of ['title', 'store']) {
      if (!parsed.headers.includes(needed)) throw new BadRequestException(`The CSV needs a "${needed}" column.`);
    }
    return parsed.rows.map(({ line, values }) => ({
      line,
      row: {
        title: values.title ?? '',
        brand: values.brand || undefined,
        gtin: /^\d{8}$|^\d{12,14}$/.test(values.gtin ?? '') ? values.gtin : undefined,
        category: values.category || undefined,
        pack: values.pack || undefined,
        store: values.store ?? '',
        price: values.price && Number(values.price) > 0 ? Number(values.price) : undefined,
      },
    }));
  }
}
