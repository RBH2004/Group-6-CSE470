import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';

/** POST /api/products/:productId/reviews – creates your review, or edits it if you already have one. */
export class UpsertReviewDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  rating: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  valueRating?: number;

  @IsString()
  @Length(3, 1000)
  comment: string;
}

export class ReportReviewDto {
  @IsString()
  @Length(3, 300)
  reason: string;
}

export class ResolveReportDto {
  @IsIn(['keep', 'remove'])
  decision: 'keep' | 'remove';
}
