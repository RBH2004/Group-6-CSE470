import { IsDateString, IsOptional, IsString } from 'class-validator';

/** Date and region filters work together; category narrows the table to one row. */
export class TrendQueryDto {
  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @IsString()
  region?: string;

  @IsOptional()
  @IsString()
  category?: string;
}
