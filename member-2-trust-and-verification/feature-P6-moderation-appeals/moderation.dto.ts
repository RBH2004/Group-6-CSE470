import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Length, Min } from 'class-validator';

export const CASE_KINDS = ['price_outlier', 'dispute', 'anomaly', 'burst', 'collusion', 'match', 'review_report', 'concern'] as const;
export const DECISIONS = ['approve', 'reject', 'confirm', 'dismiss', 'link', 'new_product', 'keep', 'remove', 'resolve'] as const;

/** P6 – every moderator action needs a written reason (5–1000 characters). */
export class DecideCaseDto {
  @IsIn(DECISIONS)
  decision: (typeof DECISIONS)[number];

  @IsString()
  @Length(5, 1000, { message: 'Give a reason of at least 5 characters for this decision.' })
  reason: string;

  /** Match cases: link to this variant instead of the suggested one. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  variantId?: number;
}

export class CreateAppealDto {
  @IsString()
  @Length(10, 1000, { message: 'Explain your appeal in at least 10 characters.' })
  reason: string;
}

export class DecideAppealDto {
  @IsIn(['uphold', 'overturn'])
  outcome: 'uphold' | 'overturn';

  @IsString()
  @Length(5, 1000, { message: 'Give a reason of at least 5 characters for this decision.' })
  reason: string;
}

/** Kept for the old /flags/:id/resolve route (price flags only). */
export class ResolveFlagDto {
  @IsIn(['approve', 'reject'])
  decision: 'approve' | 'reject';

  @IsString()
  @Length(5, 1000, { message: 'Give a reason of at least 5 characters for this decision.' })
  note: string;
}
