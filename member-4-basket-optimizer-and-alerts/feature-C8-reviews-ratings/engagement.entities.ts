/**
 * Customer engagement model: watchlist alerts + notifications (C6), concerns (C7),
 * reviews + review reports (C8) and saved baskets (C9).
 *
 *   User ─< WatchlistAlert >─ Product
 *   User ─< Notification
 *   User ─< Concern >─ Product ─ Brand      Concern ─< ConcernMessage
 *   User ─< Review >─ Product               Review ─< ReviewReport >─ User (reporter)
 *   User ─< Basket ─< BasketItem >─ ProductVariant
 */
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
  type Relation,
} from 'typeorm';
import { Product, ProductVariant } from './catalog.entities.js';
import { decimalTransformer, moneyColumn } from './column-transformers.js';
import { User } from './user.entity.js';

// ---------- C6 ----------

@Entity('watchlist_alerts')
export class WatchlistAlert {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  userId: number;

  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'userId' })
  user: Relation<User>;

  @Column()
  productId: number;

  @ManyToOne(() => Product, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'productId' })
  product: Relation<Product>;

  /** Alert when the verified price is at or below this... */
  @Column({ ...moneyColumn, nullable: true })
  targetPrice: number | null;

  /** ...or when it drops this many percent below `baselinePrice`. */
  @Column({ type: 'decimal', precision: 5, scale: 2, nullable: true, transformer: decimalTransformer })
  percentageDrop: number | null;

  /** Lowest verified price when the alert was created or last edited. */
  @Column({ ...moneyColumn, nullable: true })
  baselinePrice: number | null;

  /** true after firing; set back to false (re-armed) when the price rises above the threshold. */
  @Column({ default: false })
  triggered: boolean;

  /** false = paused by the user. */
  @Column({ default: true })
  active: boolean;

  @Column({ type: 'datetime', nullable: true })
  lastTriggeredAt: Date | null;

  @Column({ type: 'datetime', nullable: true })
  lastCheckedAt: Date | null;

  @Column({ ...moneyColumn, nullable: true })
  lastCheckedPrice: number | null;

  @CreateDateColumn()
  createdAt: Date;
}

/** In-app notification (C6 price alerts, C7 concern updates, B1/B4/B10 brand events). */
@Entity('notifications')
@Index(['userId', 'read'])
export class Notification {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  userId: number;

  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'userId' })
  user: Relation<User>;

  @Column({ type: 'simple-enum', enum: ['price_alert', 'concern', 'brand', 'moderation', 'account'] })
  kind: 'price_alert' | 'concern' | 'brand' | 'moderation' | 'account';

  @Column({ length: 140 })
  title: string;

  @Column({ type: 'text' })
  body: string;

  @Column({ default: false })
  read: boolean;

  /** true when the email copy was sent (only if SMTP is configured). */
  @Column({ default: false })
  emailed: boolean;

  @CreateDateColumn()
  createdAt: Date;
}

// ---------- C7 ----------

export enum ConcernStatus {
  Open = 'Open', // waiting for the brand
  Responded = 'Responded', // the brand has replied
  Resolved = 'Resolved', // closed by the customer or a moderator
  Escalated = 'Escalated', // no brand reply within 5 days -> moderators
}

@Entity('concerns')
export class Concern {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  userId: number;

  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'userId' })
  user: Relation<User>;

  @Column()
  productId: number;

  @ManyToOne(() => Product, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'productId' })
  product: Relation<Product>;

  @Column({ length: 80 })
  type: string;

  @Column({ type: 'text' })
  message: string;

  @Column({ type: 'simple-enum', enum: ConcernStatus, default: ConcernStatus.Open })
  status: ConcernStatus;

  @Column({ type: 'datetime', nullable: true })
  firstBrandReplyAt: Date | null;

  @Column({ type: 'datetime', nullable: true })
  escalatedAt: Date | null;

  @Column({ type: 'datetime', nullable: true })
  resolvedAt: Date | null;

  /** Customer's 1–5 rating of the brand's handling. */
  @Column({ type: 'int', nullable: true })
  replyRating: number | null;

  /** B8: sentiment of the concern text, from the Python ML model (or the keyword fallback). */
  @Column({ type: 'simple-enum', enum: ['positive', 'neutral', 'negative'], nullable: true })
  sentiment: 'positive' | 'neutral' | 'negative' | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  sentimentSource: 'ml' | 'rules' | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @OneToMany(() => ConcernMessage, (message) => message.concern)
  messages: Relation<ConcernMessage[]>;
}

@Entity('concern_messages')
export class ConcernMessage {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  concernId: number;

  @ManyToOne(() => Concern, (concern) => concern.messages, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'concernId' })
  concern: Relation<Concern>;

  @Column({ type: 'int', nullable: true })
  authorId: number | null;

  /** Display label of the author's side: Customer, Brand Representative, BrandTruth Moderator. */
  @Column({ length: 40 })
  authorLabel: string;

  @Column({ type: 'text' })
  body: string;

  @CreateDateColumn()
  createdAt: Date;
}

// ---------- C8 ----------

/** One review per user per product (unique constraint); posting again edits it. */
@Entity('reviews')
@Unique(['userId', 'productId'])
export class Review {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  userId: number;

  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'userId' })
  user: Relation<User>;

  @Column()
  productId: number;

  @ManyToOne(() => Product, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'productId' })
  product: Relation<Product>;

  @Column({ type: 'int' })
  rating: number; // 1–5 overall value for money

  @Column({ type: 'int', nullable: true })
  valueRating: number | null; // optional 1–5 value-for-money sub-score

  @Column({ type: 'text' })
  comment: string;

  /** C8 sentiment of the comment: from the Python ML model, or the rule-based fallback when it is offline. */
  @Column({ type: 'simple-enum', enum: ['positive', 'neutral', 'negative'], nullable: true })
  sentiment: 'positive' | 'neutral' | 'negative' | null;

  @Column({ type: 'decimal', precision: 4, scale: 3, nullable: true, transformer: decimalTransformer })
  sentimentConfidence: number | null;

  /** 'ml' = Python Naive Bayes model, 'rules' = NestJS keyword fallback. */
  @Column({ type: 'varchar', length: 10, nullable: true })
  sentimentSource: 'ml' | 'rules' | null;

  /** Hidden by a moderator after a report. Hidden reviews don't count in the average. */
  @Column({ default: false })
  hidden: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

export enum ReportStatus {
  Open = 'Open',
  Kept = 'Kept', // moderator decided the review is fine
  Removed = 'Removed', // moderator hid the review
}

/** A user's report of an abusive review. One report per user per review. */
@Entity('review_reports')
@Unique(['reviewId', 'reporterId'])
export class ReviewReport {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  reviewId: number;

  @ManyToOne(() => Review, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'reviewId' })
  review: Relation<Review>;

  @Column()
  reporterId: number;

  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'reporterId' })
  reporter: Relation<User>;

  @Column({ length: 300 })
  reason: string;

  @Column({ type: 'simple-enum', enum: ReportStatus, default: ReportStatus.Open })
  status: ReportStatus;

  @Column({ type: 'int', nullable: true })
  resolvedById: number | null;

  @Column({ type: 'datetime', nullable: true })
  resolvedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;
}

// ---------- C9 ----------

@Entity('baskets')
export class Basket {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  userId: number;

  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'userId' })
  user: Relation<User>;

  @Column({ length: 80 })
  name: string;

  @OneToMany(() => BasketItem, (item) => item.basket, { cascade: true })
  items: Relation<BasketItem[]>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('basket_items')
@Unique(['basketId', 'variantId'])
export class BasketItem {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  basketId: number;

  @ManyToOne(() => Basket, (basket) => basket.items, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'basketId' })
  basket: Relation<Basket>;

  @Column()
  variantId: number;

  @ManyToOne(() => ProductVariant, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'variantId' })
  variant: Relation<ProductVariant>;

  @Column({ type: 'int' })
  quantity: number;
}
