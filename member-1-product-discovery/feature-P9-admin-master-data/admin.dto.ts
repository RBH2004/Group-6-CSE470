import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';

export const MASTER_TYPES = ['categories', 'units', 'regions', 'channels', 'stores'] as const;
export type MasterType = (typeof MASTER_TYPES)[number];

/**
 * P9 – one body for every master-data type; MasterDataService checks which fields
 * each type needs (name for all, code/dimension/toBase for units, kind for channels,
 * channelId/regionId for stores) and that referenced rows are active master data.
 */
export class MasterDataDto {
  @IsOptional()
  @IsString()
  @Length(2, 100)
  name?: string;

  // units
  @IsOptional()
  @IsString()
  @Matches(/^[a-z]{1,10}$/, { message: 'Unit code must be 1–10 lowercase letters, e.g. kg.' })
  code?: string;

  @IsOptional()
  @IsIn(['mass', 'volume', 'count'])
  dimension?: 'mass' | 'volume' | 'count';

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.001)
  @Max(1_000_000)
  toBase?: number;

  // channels
  @IsOptional()
  @IsIn(['online', 'in_store'])
  kind?: 'online' | 'in_store';

  // stores
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  channelId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  regionId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(10_000)
  deliveryFee?: number;
}

export class SetActiveDto {
  @IsBoolean()
  active: boolean;

  @IsString()
  @Length(5, 300)
  reason: string;
}

export class ChangeRoleDto {
  @IsIn(['customer', 'moderator'])
  role: 'customer' | 'moderator';

  @IsString()
  @Length(5, 300)
  reason: string;
}

export class UserQueryDto {
  @IsOptional()
  @IsString()
  @Length(0, 80)
  q?: string;

  @IsOptional()
  @IsIn(['customer', 'moderator', 'brand_admin', 'brand_analyst', 'admin'])
  role?: string;
}
