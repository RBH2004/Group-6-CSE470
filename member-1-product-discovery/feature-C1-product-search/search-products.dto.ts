import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';

/** Query string of GET /api/products (C1). Every filter is optional and they combine with AND. */
export class SearchProductsDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  brand?: string;

  @IsOptional()
  @IsString()
  channel?: string;

  @IsOptional()
  @IsString()
  region?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minPrice?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  maxPrice?: number;

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  verifiedOnly?: boolean;

  /** unit = cheapest per kg / litre / piece first (default), price = cheapest pack first, name = A–Z. */
  @IsOptional()
  @IsIn(['unit', 'price', 'name'])
  sort?: 'unit' | 'price' | 'name';
}

/** Query string of GET /api/products/:slug/history (C2). */
export class PriceHistoryQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsIn([30, 90])
  days?: 30 | 90;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  variantId?: number;
}
