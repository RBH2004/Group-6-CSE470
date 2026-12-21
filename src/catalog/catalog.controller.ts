import { Body, Controller, Get, HttpCode, Ip, Param, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../auth/guards/auth.guards.js';
import type { SessionUser } from '../auth/session-user.js';
import { CatalogService } from './catalog.service.js';
import { ChannelGapService } from './channel-gap.service.js';
import { NormalizeOfferDto } from './dto/normalize.dto.js';
import { PriceHistoryQueryDto, SearchProductsDto } from './dto/search-products.dto.js';
import { PriceAnalyticsService } from './price-analytics.service.js';

/** C1 search & comparison and C2 price history. Thin: validate, call a service, return JSON. */
@Controller('api')
export class CatalogController {
  constructor(
    private readonly catalog: CatalogService,
    private readonly analytics: PriceAnalyticsService,
    private readonly channelGap: ChannelGapService,
  ) {}

  /** e.g. /api/products?q=rice&category=Rice&region=Dhaka&minPrice=100&maxPrice=900&verifiedOnly=true&sort=unit */
  @Get('products')
  search(@Query() query: SearchProductsDto, @CurrentUser() user?: SessionUser, @Ip() ip?: string) {
    return this.catalog.search(query, { userId: user?.id, ip });
  }

  @Get('catalog/filters')
  filters() {
    return this.catalog.getFilters();
  }

  @Get('products/:slug')
  detail(@Param('slug') slug: string, @CurrentUser() user?: SessionUser, @Ip() ip?: string) {
    return this.analytics.getProductPage(slug, { userId: user?.id, ip });
  }

  /** C2 chart data: /api/products/:slug/history?days=30|90&variantId=… */
  @Get('products/:slug/history')
  history(@Param('slug') slug: string, @Query() query: PriceHistoryQueryDto) {
    return this.analytics.getHistory(slug, query.days ?? 90, query.variantId);
  }

  /** P2: online vs in-store gap per region for each variant (verified prices, last 30 days). */
  @Get('products/:slug/channel-gap')
  channelGapFor(@Param('slug') slug: string) {
    return this.channelGap.forProduct(slug);
  }

  /** P2: public calculator – VAT, multipacks and delivery fee -> one per-unit price. Bad units give 400. */
  @Post('normalize')
  @HttpCode(200)
  normalize(@Body() dto: NormalizeOfferDto) {
    return this.channelGap.normalize(dto);
  }
}
