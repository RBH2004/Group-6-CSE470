import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { CurrentBrand, type BrandContext } from '../brand-access/brand-context.js';
import { BrandGuard } from '../brand-access/brand.guard.js';
import { BrandSentimentService } from './brand-sentiment.service.js';

/** B8 – anonymized sentiment & perception insights. Read-only, so analysts have full access. */
@Controller('api/brand/sentiment')
@UseGuards(BrandGuard)
export class BrandSentimentController {
  constructor(private readonly sentiment: BrandSentimentService) {}

  @Get()
  insights(@CurrentBrand() ctx: BrandContext, @Query('months') months?: string, @Query('productId') productId?: string) {
    const m = [3, 6, 12].includes(Number(months)) ? Number(months) : 6;
    return this.sentiment.insights(ctx, m, productId ? Number(productId) : undefined);
  }
}
