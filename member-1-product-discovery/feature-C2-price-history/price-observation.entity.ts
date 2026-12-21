import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { Listing } from './catalog.entities.js';
import { moneyColumn } from './column-transformers.js';

export enum ObservationSource {
  Seed = 'seed', // historical data loaded by the seed script
  Community = 'community', // a PriceSubmission verified by community votes (C5)
  Moderator = 'moderator', // a PriceSubmission approved by a moderator
  Brand = 'brand', // B2: official price from a verified brand's price feed ("Brand-declared")
  Import = 'import', // P1: a store listing import matched to the catalog (unverified until confirmed)
}

/**
 * One price seen at one listing at one moment. This is the price-history table
 * used by search (C1), price history (C2), the discount checker (C3) and the
 * "verified median" check of price submissions (C4).
 */
@Entity('price_observations')
@Index(['listingId', 'observedAt'])
export class PriceObservation {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  listingId: number;

  @ManyToOne(() => Listing, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'listingId' })
  listing: Relation<Listing>;

  @Column(moneyColumn)
  price: number;

  @Column({ type: 'datetime' })
  observedAt: Date;

  @Column({ default: true })
  verified: boolean;

  @Column({ type: 'simple-enum', enum: ObservationSource, default: ObservationSource.Seed })
  source: ObservationSource;

  /** Set when this observation came from a verified PriceSubmission. */
  @Column({ type: 'int', nullable: true })
  submissionId: number | null;

  @CreateDateColumn()
  createdAt: Date;
}
