import { Type } from 'class-transformer';
import { IsIn, IsInt, IsString, Length, Max, Min } from 'class-validator';

export const concernTypes = ['misleading price', 'fake discount', 'product issue'] as const;

/** POST /api/concerns */
export class CreateConcernDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  productId: number;

  @IsIn(concernTypes)
  type: (typeof concernTypes)[number];

  @IsString()
  @Length(10, 2000)
  message: string;
}

/** POST /api/concerns/:id/messages */
export class ConcernReplyDto {
  @IsString()
  @Length(2, 2000)
  body: string;
}

/** POST /api/concerns/:id/rating – the customer rates how the brand handled it. */
export class RateConcernDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  rating: number;
}
