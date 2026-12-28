/**
 * Catalog model: what is sold (Brand, Category, Product, ProductVariant, Unit)
 * and where it is sold (Region, Channel, Store, Listing).
 *
 *   Category ─< Product >─ Brand
 *                 │
 *                 └─< ProductVariant >─ Unit
 *                          │
 *                          └─< Listing >─ Store >─ Channel
 *                                           └──── Region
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
import { decimalTransformer, moneyColumn } from './column-transformers.js';

@Entity('brands')
export class Brand {
  @PrimaryGeneratedColumn()
  id: number;

  @Index({ unique: true })
  @Column({ length: 80 })
  name: string;

  /** B1: true once a Platform Admin approved this brand's application. Only verified brands reach brand tools. */
  @Column({ default: false })
  verified: boolean;

  /** B1: official web domain proven in the application, e.g. samsung.com. */
  @Column({ type: 'varchar', length: 120, nullable: true })
  officialDomain: string | null;

  @Column({ type: 'datetime', nullable: true })
  verifiedAt: Date | null;

  @OneToMany(() => Product, (product) => product.brand)
  products: Relation<Product[]>;
}

@Entity('categories')
export class Category {
  @PrimaryGeneratedColumn()
  id: number;

  @Index({ unique: true })
  @Column({ length: 80 })
  name: string;

  /** P9: false = retired by an admin. Hidden from new submissions and forms; history is kept. */
  @Column({ default: true })
  active: boolean;

  @OneToMany(() => Product, (product) => product.category)
  products: Relation<Product[]>;
}

/** A unit of measure. `toBase` converts to the base unit of its dimension (g, ml or piece). */
@Entity('units')
export class Unit {
  @PrimaryGeneratedColumn()
  id: number;

  @Index({ unique: true })
  @Column({ length: 10 })
  code: string; // g, kg, ml, l, pcs

  @Column({ length: 30 })
  name: string;

  @Column({ type: 'simple-enum', enum: ['mass', 'volume', 'count'] })
  dimension: 'mass' | 'volume' | 'count';

  @Column({ type: 'decimal', precision: 10, scale: 3, transformer: decimalTransformer })
  toBase: number;

  /** P9: false = retired by an admin. Hidden from new submissions and forms; history is kept. */
  @Column({ default: true })
  active: boolean;
}

@Entity('products')
export class Product {
  @PrimaryGeneratedColumn()
  id: number;

  @Index({ unique: true })
  @Column({ length: 140 })
  slug: string;

  @Column({ length: 140 })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column()
  brandId: number;

  @ManyToOne(() => Brand, (brand) => brand.products, { nullable: false })
  @JoinColumn({ name: 'brandId' })
  brand: Relation<Brand>;

  @Column()
  categoryId: number;

  @ManyToOne(() => Category, (category) => category.products, { nullable: false })
  @JoinColumn({ name: 'categoryId' })
  category: Relation<Category>;

  @OneToMany(() => ProductVariant, (variant) => variant.product)
  variants: Relation<ProductVariant[]>;

  @CreateDateColumn()
  createdAt: Date;
}

/** A concrete pack size / model of a product, e.g. "5 kg" or "8GB/256GB". */
@Entity('product_variants')
export class ProductVariant {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  productId: number;

  @ManyToOne(() => Product, (product) => product.variants, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'productId' })
  product: Relation<Product>;

  @Column({ length: 60 })
  label: string;

  /** Amount of `unit` in one pack, e.g. 5 (kg) or 1 (pcs). Used for per-unit price comparison. */
  @Column({ type: 'decimal', precision: 10, scale: 3, transformer: decimalTransformer })
  quantity: number;

  @Column()
  unitId: number;

  @ManyToOne(() => Unit, { nullable: false })
  @JoinColumn({ name: 'unitId' })
  unit: Relation<Unit>;

  /** B2: the brand's stock-keeping unit, used to match price-feed rows. Unique when set. */
  @Index({ unique: true })
  @Column({ type: 'varchar', length: 40, nullable: true })
  sku: string | null;

  /** B2: barcode (GTIN-8/12/13/14). */
  @Column({ type: 'varchar', length: 14, nullable: true })
  gtin: string | null;

  /** B2: manufacturer's suggested retail price. */
  @Column({ ...moneyColumn, nullable: true })
  msrp: number | null;

  @OneToMany(() => Listing, (listing) => listing.variant)
  listings: Relation<Listing[]>;
}

@Entity('regions')
export class Region {
  @PrimaryGeneratedColumn()
  id: number;

  @Index({ unique: true })
  @Column({ length: 60 })
  name: string;

  /** P9: false = retired by an admin. Hidden from new submissions and forms; history is kept. */
  @Column({ default: true })
  active: boolean;
}

/** Sales channel. `kind` decides how fast a price goes stale (see businessRules.staleDays). */
@Entity('channels')
export class Channel {
  @PrimaryGeneratedColumn()
  id: number;

  @Index({ unique: true })
  @Column({ length: 60 })
  name: string; // online marketplace, brand website, physical shop

  @Column({ type: 'simple-enum', enum: ['online', 'in_store'] })
  kind: 'online' | 'in_store';

  /** P9: false = retired by an admin. Hidden from new submissions and forms; history is kept. */
  @Column({ default: true })
  active: boolean;
}

@Entity('stores')
export class Store {
  @PrimaryGeneratedColumn()
  id: number;

  @Index({ unique: true })
  @Column({ length: 100 })
  name: string;

  @Column()
  channelId: number;

  @ManyToOne(() => Channel, { nullable: false })
  @JoinColumn({ name: 'channelId' })
  channel: Relation<Channel>;

  @Column()
  regionId: number;

  @ManyToOne(() => Region, { nullable: false })
  @JoinColumn({ name: 'regionId' })
  region: Relation<Region>;

  @Column({ ...moneyColumn, default: 0 })
  deliveryFee: number;

  /** B2: set for a brand's own website store, so "brand website" feed rows need no store name. */
  @Column({ type: 'int', nullable: true })
  brandId: number | null;

  /** P9: false = retired by an admin. Hidden from new submissions and forms; history is kept. */
  @Column({ default: true })
  active: boolean;

  @OneToMany(() => Listing, (listing) => listing.store)
  listings: Relation<Listing[]>;
}

/**
 * A variant sold at a store. `currentPrice`, `lastObservedAt` and `lastVerified`
 * are a cached copy of the newest PriceObservation so lists load quickly.
 */
@Entity('listings')
@Unique(['variantId', 'storeId'])
export class Listing {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  variantId: number;

  @ManyToOne(() => ProductVariant, (variant) => variant.listings, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'variantId' })
  variant: Relation<ProductVariant>;

  @Column()
  storeId: number;

  @ManyToOne(() => Store, (store) => store.listings, { nullable: false })
  @JoinColumn({ name: 'storeId' })
  store: Relation<Store>;

  @Column({ ...moneyColumn, nullable: true })
  currentPrice: number | null;

  @Column({ type: 'datetime', nullable: true })
  lastObservedAt: Date | null;

  @Column({ default: false })
  lastVerified: boolean;

  /** Where the cached price came from: 'brand' shows the "Brand-declared" label (B2). */
  @Column({ type: 'varchar', length: 12, nullable: true })
  lastSource: string | null;
}
