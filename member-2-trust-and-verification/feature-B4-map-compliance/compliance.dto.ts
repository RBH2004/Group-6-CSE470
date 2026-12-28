import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsNumber, IsOptional, IsPositive, IsString, Max, MaxLength } from 'class-validator';

/** PUT /api/brand/compliance/rules/:variantId – leave a limit out (or null) to not use it. */
export class UpsertMapRuleDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(10_000_000)
  minAdvertisedPrice?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(10_000_000)
  msrp?: number | null;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class UpdateViolationDto {
  @IsIn(['Acknowledged', 'Resolved'])
  status: 'Acknowledged' | 'Resolved';

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class ViolationQueryDto {
  @IsOptional()
  @IsIn(['New', 'Acknowledged', 'Resolved', 'open'])
  status?: 'New' | 'Acknowledged' | 'Resolved' | 'open';

  @IsOptional()
  @IsString()
  channel?: string;

  @IsOptional()
  @IsString()
  region?: string;

  @IsOptional()
  @IsIn(['below_map', 'above_msrp'])
  kind?: 'below_map' | 'above_msrp';
}
