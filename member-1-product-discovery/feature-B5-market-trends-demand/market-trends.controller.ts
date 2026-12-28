import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { CurrentBrand, type BrandContext } from '../brand-access/brand-context.js';
import { BrandGuard } from '../brand-access/brand.guard.js';
import { TrendQueryDto } from './dto/market-trends.dto.js';
import { MarketTrendService } from './market-trends.service.js';

/** B5 – market trend & demand dashboard. Analysts and admins can both read and export. */
@Controller('api/brand/trends')
@UseGuards(BrandGuard)
export class MarketTrendController {
  constructor(private readonly trends: MarketTrendService) {}

  @Get()
  dashboard(@CurrentBrand() ctx: BrandContext, @Query() query: TrendQueryDto) {
    return this.trends.dashboard(ctx, query);
  }

  @Get('export.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="market-trends.csv"')
  export(@CurrentBrand() ctx: BrandContext, @Query() query: TrendQueryDto) {
    return this.trends.exportCsv(ctx, query);
  }
}
