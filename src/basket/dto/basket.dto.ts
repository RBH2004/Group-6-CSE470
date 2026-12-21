import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsString, Length, Max, Min, ValidateNested } from 'class-validator';

export class BasketItemDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  variantId: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(99)
  quantity: number;
}

/** Body of POST /api/basket/optimize (a basket that is not saved). */
export class OptimizeBasketDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => BasketItemDto)
  items: BasketItemDto[];
}

/** Body of POST /api/baskets and PUT /api/baskets/:id. */
export class SaveBasketDto extends OptimizeBasketDto {
  @IsString()
  @Length(1, 80)
  name: string;
}
