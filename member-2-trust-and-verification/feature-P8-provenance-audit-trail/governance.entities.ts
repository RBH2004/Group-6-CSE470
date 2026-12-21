/**
 * Governance & intelligence model for the platform features P1–P9.
 *
 *   MatchCandidate     (P1) an incoming store listing and the catalog product it was matched to
 *   PriceForecast      (P5) latest 14-day forecast per variant
 *   ModerationAction   (P6) every moderator decision, always with a reason
 *   Appeal             (P6) a contributor's appeal of a ModerationAction, decided by another moderator
 *   DataRequest        (P7) export / deletion requests (the record itself, not the data)
 *   AuditLog           (P8) append-only, hash-chained log of every change to prices,
 *                           verifications, moderation decisions and master data
 */
import {
  BeforeRemove,
  BeforeUpdate,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  type Relation,
} from 'typeorm';
import { ProductVariant, Store } from './catalog.entities.js';
import { decimalTransformer, moneyColumn } from './column-transformers.js';
import { User } from './user.entity.js';

// ---------- P1 ----------

export enum MatchStatus {
  AutoMatched = 'auto_matched', // GTIN or similarity >= 0.85: linked without a human
  PendingReview = 'pending_review', // 0.60 – 0.85: waiting in the moderation queue
  Linked = 'linked', // a moderator confirmed the link
  NewProduct = 'new_product', // < 0.60 or a moderator decided it is a new product
  Rejected = 'rejected', // a moderator decided it is not a usable listing
}

@Entity('match_candidates')
export class MatchCandidate {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'simple-enum', enum: ['listing_import', 'brand_feed', 'manual'], default: 'listing_import' })
  source: 'listing_import' | 'brand_feed' | 'manual';

  @Column({ length: 200 })
  rawTitle: string;

  @Column({ type: 'varchar', length: 80, nullable: true })
  rawBrand: string | null;

  @Column({ type: 'varchar', length: 14, nullable: true })
  rawGtin: string | null;

  /** Needed only when the listing turns out to be a new product. */
  @Column({ type: 'varchar', length: 80, nullable: true })
  rawCategory: string | null;

  /** Pack size text, e.g. "2 x 500 g"; becomes the variant of a new product. */
  @Column({ type: 'varchar', length: 40, nullable: true })
  rawPack: string | null;

  @Column({ type: 'int', nullable: true })
  storeId: number | null;

  @ManyToOne(() => Store, { nullable: true })
  @JoinColumn({ name: 'storeId' })
  store: Relation<Store> | null;

  @Column({ ...moneyColumn, nullable: true })
  price: number | null;

  /** Best catalog variant found by the matcher (null when nothing scored >= 0.60). */
  @Column({ type: 'int', nullable: true })
  suggestedVariantId: number | null;

  @ManyToOne(() => ProductVariant, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'suggestedVariantId' })
  suggestedVariant: Relation<ProductVariant> | null;

  @Column({ type: 'decimal', precision: 4, scale: 3, nullable: true, transformer: decimalTransformer })
  score: number | null;

  @Column({ type: 'simple-enum', enum: ['gtin', 'text', 'none'] })
  method: 'gtin' | 'text' | 'none';

  /** title / brand / specs parts of the score, for the "why" panel. */
  @Column({ type: 'simple-json', nullable: true })
  breakdown: Record<string, unknown> | null;

  /** 'ml' when the Python service scored it, 'rules' for the TypeScript fallback. */
  @Column({ type: 'varchar', length: 10, default: 'rules' })
  engine: string;

  @Column({ type: 'simple-enum', enum: MatchStatus })
  status: MatchStatus;

  /** The variant the listing was finally linked to. */
  @Column({ type: 'int', nullable: true })
  resultVariantId: number | null;

  @Column({ type: 'int', nullable: true })
  listingId: number | null;

  @Column({ type: 'int', nullable: true })
  importedById: number | null;

  @Column({ type: 'int', nullable: true })
  decidedById: number | null;

  @Column({ type: 'datetime', nullable: true })
  decidedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;
}

// ---------- P5 ----------

@Entity('price_forecasts')
export class PriceForecast {
  @PrimaryGeneratedColumn()
  id: number;

  @Index({ unique: true })
  @Column()
  variantId: number;

  @ManyToOne(() => ProductVariant, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'variantId' })
  variant: Relation<ProductVariant>;

  @Column({ type: 'simple-enum', enum: ['likely_to_drop', 'stable', 'likely_to_rise'] })
  direction: 'likely_to_drop' | 'stable' | 'likely_to_rise';

  @Column(moneyColumn)
  currentPrice: number;

  @Column(moneyColumn)
  predictedPrice: number;

  @Column({ type: 'decimal', precision: 6, scale: 1, transformer: decimalTransformer })
  expectedChangePct: number;

  /** Backtest error on the held-out last 14 days, in percent. */
  @Column({ type: 'decimal', precision: 6, scale: 2, nullable: true, transformer: decimalTransformer })
  mape: number | null;

  @Column()
  observations: number;

  @Column({ default: 14 })
  horizonDays: number;

  @Column({ length: 30, default: 'holt-linear' })
  model: string;

  @Column({ type: 'varchar', length: 10, default: 'rules' })
  engine: string;

  @Column({ type: 'simple-json' })
  points: Array<{ day: string; price: number }>;

  @Column({ type: 'datetime' })
  generatedAt: Date;
}

// ---------- P6 ----------

export type CaseKind = 'price_outlier' | 'dispute' | 'anomaly' | 'burst' | 'collusion' | 'match' | 'review_report' | 'concern';

@Entity('moderation_actions')
@Index(['subjectUserId'])
export class ModerationAction {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  moderatorId: number;

  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'moderatorId' })
  moderator: Relation<User>;

  @Column({ type: 'varchar', length: 20 })
  caseKind: CaseKind;

  /** Id in the case's own table: moderation_flags, review_reports or concerns. */
  @Column()
  caseId: number;

  @Column({ length: 20 })
  decision: string;

  @Column({ type: 'text' })
  reason: string;

  /** The contributor this decision affects (submitter, review author, flagged account). */
  @Column({ type: 'int', nullable: true })
  subjectUserId: number | null;

  /** What the decision changed, e.g. "submission #12" – shown in "My decisions". */
  @Column({ length: 160 })
  targetLabel: string;

  @Column({ type: 'decimal', precision: 4, scale: 2, nullable: true, transformer: decimalTransformer })
  trustDelta: number | null;

  /** Only decisions against a contributor can be appealed (a rejection, a removed review, a manipulation penalty). */
  @Column({ default: false })
  appealable: boolean;

  @CreateDateColumn()
  createdAt: Date;
}

export enum AppealStatus {
  Open = 'Open',
  Upheld = 'Upheld', // the original decision stands
  Overturned = 'Overturned', // the original decision is reversed
}

@Entity('appeals')
@Unique(['actionId'])
export class Appeal {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  actionId: number;

  @ManyToOne(() => ModerationAction, { nullable: false })
  @JoinColumn({ name: 'actionId' })
  action: Relation<ModerationAction>;

  @Column()
  appellantId: number;

  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'appellantId' })
  appellant: Relation<User>;

  @Column({ type: 'text' })
  reason: string;

  @Column({ type: 'simple-enum', enum: AppealStatus, default: AppealStatus.Open })
  status: AppealStatus;

  @Column({ type: 'int', nullable: true })
  decidedById: number | null;

  @Column({ type: 'text', nullable: true })
  decisionReason: string | null;

  @Column({ type: 'datetime', nullable: true })
  decidedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;
}

// ---------- P7 ----------

@Entity('data_requests')
export class DataRequest {
  @PrimaryGeneratedColumn()
  id: number;

  /** Kept as a plain number: after a deletion the user row is anonymized, not removed. */
  @Column()
  userId: number;

  @Column({ type: 'simple-enum', enum: ['export', 'delete'] })
  type: 'export' | 'delete';

  @Column({ type: 'simple-enum', enum: ['completed', 'failed'], default: 'completed' })
  status: 'completed' | 'failed';

  /** e.g. record counts in the export, or what the deletion anonymized. */
  @Column({ type: 'simple-json', nullable: true })
  details: Record<string, unknown> | null;

  @CreateDateColumn()
  createdAt: Date;
}

// ---------- P8 ----------

/**
 * Append-only. The entity listeners below make TypeORM refuse to update or delete a row,
 * the API has no update/delete route, and the hash chain exposes edits made directly in SQL.
 */
@Entity('audit_logs')
@Index(['entityType', 'entityId'])
@Index(['actorId'])
export class AuditLog {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ length: 60 })
  action: string; // e.g. submission.created, vote.cast, moderation.decided, store.deactivated

  @Column({ length: 40 })
  entityType: string;

  @Column({ type: 'varchar', length: 40, nullable: true })
  entityId: string | null;

  @Column({ type: 'int', nullable: true })
  actorId: number | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  actorRole: string | null;

  @Column({ length: 300 })
  summary: string;

  /** JSON text (kept as text so the hash covers exactly what is stored). */
  @Column({ type: 'text', nullable: true })
  details: string | null;

  @Index()
  @Column({ type: 'datetime' })
  createdAt: Date;

  @Column({ length: 64 })
  previousHash: string;

  @Index({ unique: true })
  @Column({ length: 64 })
  hash: string;

  @BeforeUpdate()
  preventUpdate() {
    throw new Error('Audit log entries cannot be changed.');
  }

  @BeforeRemove()
  preventRemove() {
    throw new Error('Audit log entries cannot be deleted.');
  }
}
