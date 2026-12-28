import { Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsInt, IsNumber, IsOptional, IsPositive, IsString, Length, Max, Min } from 'class-validator';

/** Used by both the pre-check and the save. */
export class BrandPromotionDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  listingId: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(10_000_000)
  claimedOriginalPrice: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(10_000_000)
  promoPrice: number;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsDateString()
  endsAt: string;
}

export class SaveBrandPromotionDto extends BrandPromotionDto {
  @IsString()
  @Length(3, 120)
  title: string;

  /** Must be true to save a promotion the pre-check labels Inflated. */
  @IsOptional()
  @IsBoolean()
  acknowledgeWarning?: boolean;
}
