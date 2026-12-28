import { Type } from 'class-transformer';
import { IsInt, IsNumber, IsOptional, IsPositive, Max, Min } from 'class-validator';

/** Body of POST /api/discount-check (C3): "Was X, Now Y" for one product. */
export class CheckDiscountDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  productId: number;

  /** Pack size / model. Defaults to the product's first variant, so 1 kg and 5 kg prices are never mixed. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  variantId?: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(10_000_000)
  claimedOriginalPrice: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(10_000_000)
  currentPrice: number;
}
