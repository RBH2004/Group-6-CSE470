import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { Listing } from './catalog.entities.js';
import { moneyColumn } from './column-transformers.js';

/**
 * C3 – a "Was X, Now Y" promotion advertised by a store for one listing
 * (one pack size at one store). The discount checker judges X against the
 * highest verified price in the 30 days BEFORE the promotion started.
 */
@Entity('promotions')
@Index(['startsAt', 'endsAt'])
export class Promotion {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  listingId: number;

  @ManyToOne(() => Listing, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'listingId' })
  listing: Relation<Listing>;

  @Column({ length: 120 })
  title: string;

  /** The crossed-out "was" price on the banner. */
  @Column(moneyColumn)
  claimedOriginalPrice: number;

  /** The advertised sale price. */
  @Column(moneyColumn)
  promoPrice: number;

  @Column({ type: 'datetime' })
  startsAt: Date;

  @Column({ type: 'datetime' })
  endsAt: Date;

  /** B7: set when a verified brand logged the promotion itself. */
  @Column({ type: 'int', nullable: true })
  brandId: number | null;

  /** B7: verdict of the honesty pre-check when it was saved (same rule as C3). */
  @Column({ type: 'varchar', length: 20, nullable: true })
  precheckVerdict: string | null;

  /** B7: true when the brand saved it although the pre-check said Inflated. */
  @Column({ default: false })
  warningAcknowledged: boolean;

  /** Who added it (moderator or brand account); null for seeded data. */
  @Column({ type: 'int', nullable: true })
  createdById: number | null;

  @CreateDateColumn()
  createdAt: Date;
}
