import { Body, Controller, Get, Header, Param, ParseIntPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { BrandAdminOnly, CurrentBrand, type BrandContext } from '../brand-access/brand-context.js';
import { BrandGuard } from '../brand-access/brand.guard.js';
import { BrandCatalogService } from './brand-catalog.service.js';
import { CreateBrandProductDto, UpdateVariantDto, UploadCsvDto, VariantDto } from './dto/brand-catalog.dto.js';

/** B2 – catalog and official price feed. Analysts can read; only the Brand Admin can change. */
@Controller('api/brand/catalog')
@UseGuards(BrandGuard)
export class BrandCatalogController {
  constructor(private readonly catalog: BrandCatalogService) {}

  @Get()
  list(@CurrentBrand() ctx: BrandContext) {
    return this.catalog.catalog(ctx);
  }

  @Post('products')
  @BrandAdminOnly()
  createProduct(@CurrentBrand() ctx: BrandContext, @Body() dto: CreateBrandProductDto) {
    return this.catalog.createProduct(ctx, dto);
  }

  @Post('products/:id/variants')
  @BrandAdminOnly()
  addVariant(@CurrentBrand() ctx: BrandContext, @Param('id', ParseIntPipe) id: number, @Body() dto: VariantDto) {
    return this.catalog.addVariant(ctx, id, dto);
  }

  @Patch('variants/:id')
  @BrandAdminOnly()
  updateVariant(@CurrentBrand() ctx: BrandContext, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateVariantDto) {
    return this.catalog.updateVariant(ctx, id, dto);
  }

  @Post('feed')
  @BrandAdminOnly()
  upload(@CurrentBrand() ctx: BrandContext, @Body() dto: UploadCsvDto) {
    return this.catalog.uploadFeed(ctx, dto);
  }

  @Get('feed/uploads')
  uploads(@CurrentBrand() ctx: BrandContext) {
    return this.catalog.uploadHistory(ctx);
  }

  @Get('feed/uploads/:id')
  report(@CurrentBrand() ctx: BrandContext, @Param('id', ParseIntPipe) id: number) {
    return this.catalog.uploadReport(ctx, id);
  }

  @Get('feed/template.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="price-feed-template.csv"')
  template(@CurrentBrand() ctx: BrandContext) {
    return this.catalog.template(ctx);
  }

  @Get('official-prices')
  officialPrices(@CurrentBrand() ctx: BrandContext) {
    return this.catalog.officialPriceList(ctx);
  }
}
