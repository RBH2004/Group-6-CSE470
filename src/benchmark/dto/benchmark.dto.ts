import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Min } from 'class-validator';

export class TrackCompetitorDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  ownProductId: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  competitorProductId: number;

  @IsOptional()
  @IsIn(['manual', 'auto'])
  source?: 'manual' | 'auto';
}

export class BenchmarkQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsIn([30, 90, 180])
  days?: 30 | 90 | 180;
}
