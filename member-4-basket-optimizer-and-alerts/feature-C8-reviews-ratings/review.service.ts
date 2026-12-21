import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { SessionUser } from '../auth/session-user.js';
import { ratingSummary } from '../common/engagement-rules.js';
import { sentimentCounts } from '../common/sentiment-rules.js';
import { Product } from '../entities/catalog.entities.js';
import { User } from '../entities/user.entity.js';
import { ReportStatus, Review, ReviewReport } from '../entities/engagement.entities.js';
import type { ReportReviewDto, ResolveReportDto, UpsertReviewDto } from './dto/review.dto.js';
import { SentimentClient } from './sentiment.client.js';

/**
 * C8 – value-for-money ratings and reviews (SRS R8).
 *  - One review per user per product (unique index). Posting again edits it.
 *  - Rating must be a whole number 1–5 (DTO validation).
 *  - Product page shows the average and the 1–5 star distribution.
 *  - Reported reviews go to the moderation queue; a moderator can hide them.
 *  - Every comment gets a sentiment label from the Python ML model (keyword fallback offline).
 */
@Injectable()
export class ReviewService {
  constructor(
    @InjectRepository(Review) private readonly reviews: Repository<Review>,
    @InjectRepository(ReviewReport) private readonly reports: Repository<ReviewReport>,
    @InjectRepository(Product) private readonly products: Repository<Product>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly sentiment: SentimentClient,
  ) {}

  async forProduct(productId: number, viewerId?: number) {
    if (!(await this.products.existsBy({ id: productId }))) throw new NotFoundException('Product not found.');
    const rows = await this.reviews.find({ where: { productId, hidden: false }, relations: { user: true }, order: { updatedAt: 'DESC' } });
    const views = rows.map((review) => ({
      id: review.id,
      user: review.user.name,
      rating: review.rating,
      valueRating: review.valueRating,
      comment: review.comment,
      sentiment: review.sentiment,
      sentimentSource: review.sentimentSource,
      createdAt: review.createdAt,
      edited: review.updatedAt.getTime() - review.createdAt.getTime() > 1000,
      mine: review.userId === viewerId,
    }));
    return {
      summary: { ...ratingSummary(rows.map((r) => r.rating)), sentiment: sentimentCounts(rows.map((r) => r.sentiment)) },
      myReview: views.find((v) => v.mine) ?? null,
      reviews: views,
    };
  }

  /** Create or edit the caller's single review of this product. */
  async upsert(user: SessionUser, productId: number, dto: UpsertReviewDto) {
    if (!(await this.products.existsBy({ id: productId }))) throw new NotFoundException('Product not found.');
    const existing = await this.reviews.findOneBy({ userId: user.id, productId });
    const review = existing ?? this.reviews.create({ userId: user.id, productId });
    review.rating = dto.rating;
    review.valueRating = dto.valueRating ?? null;
    review.comment = dto.comment.trim();
    const [label] = await this.sentiment.classify([review.comment]);
    review.sentiment = label.label;
    review.sentimentConfidence = label.confidence;
    review.sentimentSource = label.source;
    await this.reviews.save(review);
    return {
      success: true,
      edited: Boolean(existing),
      review: { id: review.id, rating: review.rating, comment: review.comment, sentiment: review.sentiment, sentimentSource: review.sentimentSource },
    };
  }

  async remove(user: SessionUser, productId: number) {
    const result = await this.reviews.delete({ userId: user.id, productId });
    if (!result.affected) throw new NotFoundException('You have no review for this product.');
    return { success: true };
  }

  async report(user: SessionUser, reviewId: number, dto: ReportReviewDto) {
    const review = await this.reviews.findOneBy({ id: reviewId });
    if (!review || review.hidden) throw new NotFoundException('Review not found.');
    if (review.userId === user.id) throw new BadRequestException('You cannot report your own review.');
    if (await this.reports.existsBy({ reviewId, reporterId: user.id })) throw new ConflictException('You already reported this review.');
    await this.reports.save(this.reports.create({ reviewId, reporterId: user.id, reason: dto.reason.trim() }));
    return { success: true, message: 'Thanks. A moderator will look at this review.' };
  }

  /**
   * Anonymized sentiment insights for a brand account: per product of its brand,
   * review count, average rating and positive / neutral / negative counts. No reviewer names.
   */
  async brandInsightsForUser(userId: number) {
    const user = await this.users.findOneBy({ id: userId }); // brandId read fresh from the database
    return this.brandInsights(user?.brandId ?? null);
  }

  async brandInsights(brandId: number | null) {
    if (!brandId) throw new ForbiddenException('This brand account is not linked to a brand yet.');
    const rows = await this.reviews.find({ where: { hidden: false, product: { brandId } }, relations: { product: true } });
    const byProduct = new Map<number, { productId: number; productName: string; ratings: number[]; labels: Review['sentiment'][] }>();
    for (const review of rows) {
      const entry = byProduct.get(review.productId) ?? { productId: review.productId, productName: review.product.name, ratings: [], labels: [] };
      entry.ratings.push(review.rating);
      entry.labels.push(review.sentiment);
      byProduct.set(review.productId, entry);
    }
    const products = [...byProduct.values()].map((p) => ({
      productId: p.productId,
      productName: p.productName,
      reviews: p.ratings.length,
      averageRating: ratingSummary(p.ratings).average,
      sentiment: sentimentCounts(p.labels),
    }));
    return { totals: sentimentCounts(rows.map((r) => r.sentiment)), products: products.sort((a, b) => b.sentiment.negative - a.sentiment.negative) };
  }

  // ---------- moderation ----------

  async openReports() {
    const rows = await this.reports.find({
      where: { status: ReportStatus.Open },
      relations: { review: { user: true, product: true }, reporter: true },
      order: { createdAt: 'ASC' },
    });
    return rows.map((report) => ({
      id: report.id,
      reason: report.reason,
      reportedBy: report.reporter.name,
      createdAt: report.createdAt,
      review: {
        id: report.review.id,
        productName: report.review.product.name,
        author: report.review.user.name,
        rating: report.review.rating,
        comment: report.review.comment,
      },
    }));
  }

  /** keep = report dismissed; remove = review hidden (and every open report on it closed). */
  async resolveReport(moderator: SessionUser, reportId: number, dto: ResolveReportDto) {
    const report = await this.reports.findOneBy({ id: reportId });
    if (!report) throw new NotFoundException('Report not found.');
    if (report.status !== ReportStatus.Open) throw new BadRequestException('This report is already resolved.');
    const status = dto.decision === 'remove' ? ReportStatus.Removed : ReportStatus.Kept;

    if (dto.decision === 'remove') {
      await this.reviews.update({ id: report.reviewId }, { hidden: true });
      await this.reports.update({ reviewId: report.reviewId, status: ReportStatus.Open }, { status, resolvedById: moderator.id, resolvedAt: new Date() });
    } else {
      await this.reports.update({ id: report.id }, { status, resolvedById: moderator.id, resolvedAt: new Date() });
    }
    return { success: true, status };
  }
}
