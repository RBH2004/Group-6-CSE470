import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsNumber, IsOptional, IsPositive, IsString, Length, Max, Min } from 'class-validator';

/** POST /api/promotions – a moderator or brand account records a store's "Was X, Now Y" banner. */
export class CreatePromotionDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  listingId: number;

  @IsString()
  @Length(3, 120)
  title: string;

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

  /** Defaults to now. */
  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsDateString()
  endsAt: string;
}
