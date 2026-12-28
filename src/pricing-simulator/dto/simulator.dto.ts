import { Type } from 'class-transformer';
import { IsIn, IsInt, IsNumber, IsOptional, IsPositive, Max, Min } from 'class-validator';

export class SimulateDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  productId: number;

  /** signals = weekly verified price vs. demand signals; sales = the brand's uploaded orders (B6). */
  @IsOptional()
  @IsIn(['signals', 'sales'])
  source?: 'signals' | 'sales';

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(10_000_000)
  newPrice: number;
}
