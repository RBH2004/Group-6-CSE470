/**
 * Brand accounts model (B1 verification & team, B10 plans & billing).
 *
 *   User ─< BrandApplication >─ Brand          (Submitted -> Approved | Rejected)
 *   Brand ─< BrandInvite                        (72-hour team invites for analysts)
 *   Brand ── Subscription >─ Plan               (Free / Pro, limits enforced on the server)
 *   Brand ─< PaymentAttempt ─ Invoice           (sandbox payments, invoices only after success)
 *   Brand ─< ExportRecord                        (counts CSV exports for the plan limit)
 * Team membership itself is User.brandId + User.role (brand_admin / brand_analyst).
 */
import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { Brand } from './catalog.entities.js';
import { moneyColumn } from './column-transformers.js';
import { User } from './user.entity.js';

export enum ApplicationStatus {
  Submitted = 'Submitted',
  Approved = 'Approved',
  Rejected = 'Rejected',
}

@Entity('brand_applications')
export class BrandApplication {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  applicantId: number;

  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'applicantId' })
  applicant: Relation<User>;

  /** Brand name as typed. Linked to an existing catalog brand on approval when the names match. */
  @Column({ length: 80 })
  brandName: string;

  @Column({ length: 120 })
  officialDomain: string;

  /** Must be on the official domain (proof of ownership). */
  @Column({ length: 120 })
  contactEmail: string;

  @Column({ length: 40 })
  tradeLicenceNumber: string;

  /** Stored file name of the uploaded trade licence (uploads/evidence). */
  @Column({ type: 'varchar', length: 80, nullable: true })
  licenceFile: string | null;

  @Column({ type: 'varchar', length: 40, nullable: true })
  licenceMimeType: string | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ type: 'simple-enum', enum: ApplicationStatus, default: ApplicationStatus.Submitted })
  status: ApplicationStatus;

  @Column({ type: 'varchar', length: 300, nullable: true })
  rejectionReason: string | null;

  @Column({ type: 'int', nullable: true })
  brandId: number | null;

  @Column({ type: 'int', nullable: true })
  reviewedById: number | null;

  @Column({ type: 'datetime', nullable: true })
  reviewedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;
}

@Entity('brand_invites')
export class BrandInvite {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  brandId: number;

  @ManyToOne(() => Brand, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'brandId' })
  brand: Relation<Brand>;

  @Column({ length: 120 })
  email: string;

  /** Random token in the invite link. */
  @Index({ unique: true })
  @Column({ length: 64 })
  token: string;

  @Column()
  invitedById: number;

  @Column({ type: 'datetime' })
  expiresAt: Date;

  @Column({ type: 'datetime', nullable: true })
  acceptedAt: Date | null;

  @Column({ type: 'int', nullable: true })
  acceptedById: number | null;

  @Column({ type: 'datetime', nullable: true })
  revokedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;
}

@Entity('plans')
export class Plan {
  @PrimaryGeneratedColumn()
  id: number;

  @Index({ unique: true })
  @Column({ length: 20 })
  code: string; // free | pro

  @Column({ length: 40 })
  name: string;

  @Column({ type: 'varchar', length: 200, default: '' })
  description: string;

  @Column(moneyColumn)
  priceMonthly: number;

  @Column({ type: 'int' })
  maxCompetitors: number;

  @Column({ type: 'int' })
  maxUploadRows: number;

  @Column({ type: 'int' })
  maxUploadBytes: number;

  @Column({ type: 'int' })
  monthlyExports: number;
}

@Entity('subscriptions')
export class Subscription {
  @PrimaryGeneratedColumn()
  id: number;

  @Index({ unique: true })
  @Column()
  brandId: number;

  @ManyToOne(() => Brand, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'brandId' })
  brand: Relation<Brand>;

  @Column()
  planId: number;

  @ManyToOne(() => Plan, { nullable: false })
  @JoinColumn({ name: 'planId' })
  plan: Relation<Plan>;

  @Column({ type: 'datetime' })
  startedAt: Date;

  /** Paid plans renew monthly; null for Free. */
  @Column({ type: 'datetime', nullable: true })
  currentPeriodEnd: Date | null;
}

@Entity('payment_attempts')
export class PaymentAttempt {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  brandId: number;

  @Column()
  userId: number;

  @Column({ length: 20 })
  planCode: string;

  @Column(moneyColumn)
  amount: number;

  /** Only the last 4 digits are ever stored. */
  @Column({ length: 4 })
  cardLast4: string;

  @Column({ type: 'simple-enum', enum: ['succeeded', 'failed'] })
  status: 'succeeded' | 'failed';

  @Column({ type: 'varchar', length: 120, nullable: true })
  failureReason: string | null;

  @Column({ length: 40 })
  reference: string;

  @CreateDateColumn()
  createdAt: Date;
}

@Entity('invoices')
export class Invoice {
  @PrimaryGeneratedColumn()
  id: number;

  @Index({ unique: true })
  @Column({ length: 30 })
  number: string;

  @Column()
  brandId: number;

  @ManyToOne(() => Brand, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'brandId' })
  brand: Relation<Brand>;

  @Column()
  paymentId: number;

  @Column({ length: 20 })
  planCode: string;

  @Column({ length: 80 })
  description: string;

  @Column(moneyColumn)
  amount: number;

  @Column({ type: 'datetime' })
  periodStart: Date;

  @Column({ type: 'datetime' })
  periodEnd: Date;

  @Column({ length: 120 })
  billedTo: string;

  @CreateDateColumn()
  issuedAt: Date;
}

@Entity('export_records')
@Index(['brandId', 'createdAt'])
export class ExportRecord {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  brandId: number;

  @Column()
  userId: number;

  @Column({ length: 40 })
  report: string;

  @CreateDateColumn()
  createdAt: Date;
}
