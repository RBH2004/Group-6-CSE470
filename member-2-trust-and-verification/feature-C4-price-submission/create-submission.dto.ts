import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, Max, MaxLength, Min } from 'class-validator';

/**
 * Text fields of the multipart form `POST /api/submissions`.
 * The files themselves arrive separately (field name "evidence").
 * Multipart values are strings, so @Type converts them to numbers first.
 */
export class CreateSubmissionDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  variantId: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  storeId: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(10_000_000)
  price: number;

  /** ISO date or date-time when the price was seen. Defaults to now. */
  @IsOptional()
  @IsDateString()
  observedAt?: string;

  @IsOptional()
  @IsIn(['photo', 'receipt'])
  evidenceKind?: 'photo' | 'receipt';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
