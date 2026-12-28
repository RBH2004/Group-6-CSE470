/**
 * Community model for C4 (price submission) and C5 (community verification).
 *
 *   User ─< PriceSubmission >─ Listing
 *               ├─< Evidence            (photo / receipt files)
 *               ├─< VerificationVote >─ User (voter)
 *               └─< ModerationFlag
 *   User ─< TrustScoreEvent            (audit trail of every trust change)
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
  type Relation,
} from 'typeorm';
import { Listing } from './catalog.entities.js';
import { decimalTransformer, moneyColumn } from './column-transformers.js';
import { User } from './user.entity.js';

export enum SubmissionStatus {
  Pending = 'Pending', // waiting for community votes
  UnderReview = 'UnderReview', // sent to moderators (auto-flagged or disputed)
  Verified = 'Verified',
  Rejected = 'Rejected',
}

export enum VoteDecision {
  Confirm = 'confirm',
  Dispute = 'dispute',
}

@Entity('price_submissions')
@Index(['userId', 'listingId', 'observedAt'])
export class PriceSubmission {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  userId: number;

  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'userId' })
  user: Relation<User>;

  @Column()
  listingId: number;

  @ManyToOne(() => Listing, { nullable: false })
  @JoinColumn({ name: 'listingId' })
  listing: Relation<Listing>;

  @Column(moneyColumn)
  price: number;

  /** When the customer saw the price (may be earlier than createdAt). */
  @Column({ type: 'datetime' })
  observedAt: Date;

  @Column({ type: 'simple-enum', enum: SubmissionStatus, default: SubmissionStatus.Pending })
  status: SubmissionStatus;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  /** Verified median the price was compared against when it was submitted (null = no data). */
  @Column({ ...moneyColumn, nullable: true })
  referenceMedian: number | null;

  /** |price - median| / median, e.g. 0.65 = 65 % away from the median. */
  @Column({ type: 'decimal', precision: 8, scale: 4, nullable: true, transformer: decimalTransformer })
  deviation: number | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  flagReason: string | null;

  /** Sum of the trust weights of all "confirm" votes. */
  @Column({ type: 'decimal', precision: 6, scale: 2, default: 0, transformer: decimalTransformer })
  confirmScore: number;

  @Column({ default: 0 })
  disputeCount: number;

  @Column({ type: 'datetime', nullable: true })
  decidedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @OneToMany(() => Evidence, (evidence) => evidence.submission)
  evidence: Relation<Evidence[]>;

  @OneToMany(() => VerificationVote, (vote) => vote.submission)
  votes: Relation<VerificationVote[]>;
}

/** A proof file (shelf photo or receipt) attached to a submission. Stored on disk, metadata here. */
@Entity('evidence')
export class Evidence {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  submissionId: number;

  @ManyToOne(() => PriceSubmission, (submission) => submission.evidence, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'submissionId' })
  submission: Relation<PriceSubmission>;

  @Column({ type: 'simple-enum', enum: ['photo', 'receipt'] })
  kind: 'photo' | 'receipt';

  @Column({ length: 255 })
  originalName: string;

  /** Random file name on disk (never the user's file name). */
  @Column({ length: 80 })
  storedName: string;

  @Column({ length: 60 })
  mimeType: string;

  @Column()
  sizeBytes: number;

  @CreateDateColumn()
  createdAt: Date;
}

/** One vote per user per submission – enforced by the unique constraint. */
@Entity('verification_votes')
@Unique(['submissionId', 'voterId'])
export class VerificationVote {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  submissionId: number;

  @ManyToOne(() => PriceSubmission, (submission) => submission.votes, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'submissionId' })
  submission: Relation<PriceSubmission>;

  @Column()
  voterId: number;

  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'voterId' })
  voter: Relation<User>;

  @Column({ type: 'simple-enum', enum: VoteDecision })
  decision: VoteDecision;

  /** The voter's trust score at the moment of voting. */
  @Column({ type: 'decimal', precision: 4, scale: 2, transformer: decimalTransformer })
  weight: number;

  @CreateDateColumn()
  createdAt: Date;
}

/** Audit trail: every change to a user's trust score and why. */
@Entity('trust_score_events')
export class TrustScoreEvent {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  userId: number;

  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'userId' })
  user: Relation<User>;

  @Column({ type: 'decimal', precision: 4, scale: 2, transformer: decimalTransformer })
  delta: number;

  @Column({ type: 'decimal', precision: 4, scale: 2, transformer: decimalTransformer })
  scoreAfter: number;

  @Column({ length: 160 })
  reason: string;

  @Column({ type: 'int', nullable: true })
  submissionId: number | null;

  @CreateDateColumn()
  createdAt: Date;
}

export enum FlagStatus {
  Open = 'Open',
  Resolved = 'Resolved',
}

/**
 * What raised the flag (P6 queue). Submission flags: price_outlier (C4 > 60 % from median),
 * dispute (C5 two disputes), anomaly (P3 z-score). Account flags: burst, collusion (P3).
 * Catalog flags: match (P1 unclear product match).
 */
export enum FlagKind {
  PriceOutlier = 'price_outlier',
  Dispute = 'dispute',
  Anomaly = 'anomaly',
  Burst = 'burst',
  Collusion = 'collusion',
  Match = 'match',
}

/** An item in the moderation queue (reported reviews and escalated concerns live in their own tables). */
@Entity('moderation_flags')
export class ModerationFlag {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'simple-enum', enum: FlagKind, default: FlagKind.PriceOutlier })
  kind: FlagKind;

  /** 1 low – 4 critical; the queue sorts by severity, then age. */
  @Column({ default: 2 })
  severity: number;

  @Column({ type: 'int', nullable: true })
  submissionId: number | null;

  @ManyToOne(() => PriceSubmission, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'submissionId' })
  submission: Relation<PriceSubmission> | null;

  /** Account flags: the account under suspicion (and the second account of a collusion pair). */
  @Column({ type: 'int', nullable: true })
  subjectUserId: number | null;

  @Column({ type: 'int', nullable: true })
  relatedUserId: number | null;

  /** P1 match flags. */
  @Column({ type: 'int', nullable: true })
  matchCandidateId: number | null;

  /** Evidence for the moderator, e.g. { z: 4.2, mean: 21000 } or { count: 14, windowStart }. */
  @Column({ type: 'simple-json', nullable: true })
  details: Record<string, unknown> | null;

  @Column({ length: 255 })
  reason: string;

  @Column({ type: 'simple-enum', enum: FlagStatus, default: FlagStatus.Open })
  status: FlagStatus;

  @Column({ type: 'simple-enum', enum: ['approved', 'rejected'], nullable: true })
  resolution: 'approved' | 'rejected' | null;

  @Column({ type: 'int', nullable: true })
  resolvedById: number | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  resolutionNote: string | null;

  @Column({ type: 'datetime', nullable: true })
  resolvedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;
}
