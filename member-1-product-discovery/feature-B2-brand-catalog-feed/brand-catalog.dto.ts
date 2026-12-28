import { Type } from 'class-transformer';
import { IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';

export class VariantDto {
  @IsString()
  @Length(1, 60)
  label: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 })
  @IsPositive()
  quantity: number;

  @IsIn(['g', 'kg', 'ml', 'l', 'pcs'])
  unit: string;

  @IsOptional()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9\-_.]{1,39}$/, { message: 'SKU must be 2–40 letters, digits, "-", "_" or ".".' })
  sku?: string;

  @IsOptional()
  @Matches(/^(\d{8}|\d{12}|\d{13}|\d{14})$/, { message: 'GTIN must be 8, 12, 13 or 14 digits.' })
  gtin?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(10_000_000)
  msrp?: number;
}

export class CreateBrandProductDto {
  @IsString()
  @Length(3, 120)
  name: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  categoryId: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ValidateNested()
  @Type(() => VariantDto)
  variant: VariantDto;
}

/** PATCH a variant: any subset. An empty string clears SKU / GTIN. */
export class UpdateVariantDto {
  @IsOptional()
  @IsString()
  @Length(1, 60)
  label?: string;

  @IsOptional()
  @Matches(/^$|^[A-Za-z0-9][A-Za-z0-9\-_.]{1,39}$/, { message: 'SKU must be 2–40 letters, digits, "-", "_" or ".".' })
  sku?: string;

  @IsOptional()
  @Matches(/^$|^(\d{8}|\d{12}|\d{13}|\d{14})$/, { message: 'GTIN must be 8, 12, 13 or 14 digits.' })
  gtin?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(10_000_000)
  msrp?: number;
}

/** The browser reads the CSV file and sends its text, so the server can check size and rows itself. */
export class UploadCsvDto {
  @IsString()
  @Length(1, 120)
  fileName: string;

  @IsString()
  @MaxLength(5 * 1024 * 1024)
  csv: string;
}
