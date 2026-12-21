import { Type } from 'class-transformer';
import { IsBoolean, IsNumber, IsOptional, IsString, Length, Max, Min } from 'class-validator';

/** P2 calculator input: "৳480 for 2 x 500 g, VAT excluded, ৳60 delivery". */
export class NormalizeOfferDto {
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  @Max(10_000_000)
  price: number;

  @IsString()
  @Length(1, 40)
  pack: string;

  @IsOptional()
  @IsBoolean()
  vatIncluded?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100_000)
  deliveryFee?: number;

  /** Optional unit the shopper wants to compare against (rejected when it is a different dimension). */
  @IsOptional()
  @IsString()
  @Length(1, 10)
  compareUnit?: string;
}
