import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, MoreThanOrEqual, Repository } from 'typeorm';
import type { BrandContext } from '../brand-access/brand-context.js';
import { stripPii } from '../common/engagement-rules.js';
import { distinctCount, suppressSmallGroup } from '../common/privacy-rules.js';
import { sentimentCounts, type Sentiment } from '../common/sentiment-rules.js';
import { extractThemes, isPriceMention, THEMES } from '../common/themes.js';
import { Concern, Review } from '../entities/engagement.entities.js';
import { SentimentClient } from '../review/sentiment.client.js';

interface Item {
  kind: 'review' | 'concern';
  productId: number;
  productName: string;
  customer: number;
  text: string;
  sentiment: Sentiment | null;
  source: 'ml' | 'rules' | null;
  date: Date;
}

/**
 * B8 – customer sentiment & perception insights for a brand.
 *  - Every review (C8) and concern (C7) about the brand's products carries a sentiment label from
 *    the Python ML model (keyword fallback offline). Concerns that have none are labelled here.
 *  - Monthly trend, top themes (keyword tags) and price-perception mentions.
 *  - Privacy: names are never returned; quotes go through stripPii (no emails or phone numbers);
 *    a month or theme covering fewer than 5 distinct customers is suppressed (P7).
 */
@Injectable()
export class BrandSentimentService {
  constructor(
    @InjectRepository(Review) private readonly reviews: Repository<Review>,
    @InjectRepository(Concern) private readonly concerns: Repository<Concern>,
    private readonly ml: SentimentClient,
  ) {}

  async insights(ctx: BrandContext, months = 6, productId?: number, now: Date = new Date()) {
    await this.labelMissingConcerns(ctx.brandId);
    const since = new Date(now.getFullYear(), now.getMonth() - (months - 1), 1);
    const items = await this.load(ctx.brandId, since, productId);

    // ---- monthly trend ----
    const trend = [];
    for (let i = 0; i < months; i += 1) {
      const start = new Date(since.getFullYear(), since.getMonth() + i, 1);
      const end = new Date(since.getFullYear(), since.getMonth() + i + 1, 1);
      const inMonth = items.filter((x) => x.date >= start && x.date < end);
      const customers = distinctCount(inMonth.map((x) => x.customer));
      const counts = sentimentCounts(inMonth.map((x) => x.sentiment));
      const shown = suppressSmallGroup(counts, customers);
      trend.push({
        month: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}`,
        positive: shown.value?.positive ?? null,
        neutral: shown.value?.neutral ?? null,
        negative: shown.value?.negative ?? null,
        netScore: shown.value && inMonth.length ? Math.round(((counts.positive - counts.negative) / inMonth.length) * 100) : null,
        suppressed: shown.suppressed,
      });
    }

    // ---- themes ----
    const themes = Object.keys(THEMES)
      .map((theme) => {
        const tagged = items.filter((x) => extractThemes(x.text).includes(theme));
        const shown = suppressSmallGroup(sentimentCounts(tagged.map((x) => x.sentiment)), distinctCount(tagged.map((x) => x.customer)));
        return { theme, mentions: shown.suppressed ? null : tagged.length, sentiment: shown.value, suppressed: shown.suppressed, rawCount: tagged.length };
      })
      .filter((t) => t.rawCount > 0)
      .sort((a, b) => b.rawCount - a.rawCount)
      .map(({ rawCount: _raw, ...t }) => t);

    // ---- price perception ----
    const priceItems = items.filter((x) => isPriceMention(x.text));
    const priceShown = suppressSmallGroup(sentimentCounts(priceItems.map((x) => x.sentiment)), distinctCount(priceItems.map((x) => x.customer)));
    const quotes = priceShown.suppressed
      ? []
      : priceItems
          .sort((a, b) => b.date.getTime() - a.date.getTime())
          .slice(0, 6)
          .map((x) => ({ kind: x.kind, productName: x.productName, sentiment: x.sentiment, text: stripPii(x.text).slice(0, 240), date: x.date }));

    // ---- per product ----
    const byProduct = new Map<number, Item[]>();
    items.forEach((x) => byProduct.set(x.productId, [...(byProduct.get(x.productId) ?? []), x]));
    const products = [...byProduct.entries()]
      .map(([id, list]) => {
        const shown = suppressSmallGroup(sentimentCounts(list.map((x) => x.sentiment)), distinctCount(list.map((x) => x.customer)));
        return { productId: id, productName: list[0].productName, items: list.length, sentiment: shown.value, suppressed: shown.suppressed };
      })
      .sort((a, b) => b.items - a.items);

    const totalCustomers = distinctCount(items.map((x) => x.customer));
    return {
      months,
      totals: { ...suppressSmallGroup(sentimentCounts(items.map((x) => x.sentiment)), totalCustomers), reviews: items.filter((x) => x.kind === 'review').length, concerns: items.filter((x) => x.kind === 'concern').length },
      labelSources: { ml: items.filter((x) => x.source === 'ml').length, rules: items.filter((x) => x.source === 'rules').length },
      trend,
      themes,
      pricePerception: { mentions: priceShown.suppressed ? null : priceItems.length, sentiment: priceShown.value, suppressed: priceShown.suppressed, quotes },
      products,
      privacyNote: 'Names are never shown. Emails and phone numbers are removed from quotes. Groups of fewer than 5 customers are hidden.',
    };
  }

  /** Concerns raised before B8 existed (or while ML was offline) get a label on first view. */
  private async labelMissingConcerns(brandId: number) {
    const missing = await this.concerns.find({ where: { sentiment: IsNull(), product: { brandId } }, take: 200 });
    if (missing.length === 0) return;
    const labels = await this.ml.classify(missing.map((c) => c.message));
    missing.forEach((c, i) => {
      c.sentiment = labels[i].label;
      c.sentimentSource = labels[i].source;
    });
    await this.concerns.save(missing);
  }

  private async load(brandId: number, since: Date, productId?: number): Promise<Item[]> {
    const productWhere = productId ? { brandId, id: productId } : { brandId };
    const [reviews, concerns] = await Promise.all([
      this.reviews.find({ where: { hidden: false, createdAt: MoreThanOrEqual(since), product: productWhere }, relations: { product: true } }),
      this.concerns.find({ where: { createdAt: MoreThanOrEqual(since), product: productWhere }, relations: { product: true } }),
    ]);
    return [
      ...reviews.map((r) => ({ kind: 'review' as const, productId: r.productId, productName: r.product.name, customer: r.userId, text: r.comment, sentiment: r.sentiment, source: r.sentimentSource, date: r.createdAt })),
      ...concerns.map((c) => ({ kind: 'concern' as const, productId: c.productId, productName: c.product.name, customer: c.userId, text: c.message, sentiment: c.sentiment, source: c.sentimentSource, date: c.createdAt })),
    ];
  }
}
