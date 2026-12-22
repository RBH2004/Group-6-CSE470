import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import { BrandAdminOnly, CurrentBrand, type BrandContext } from '../brand-access/brand-context.js';
import { BrandGuard } from '../brand-access/brand.guard.js';
import { BrandPromotionService } from './brand-promotion.service.js';
import { BrandPromotionDto, SaveBrandPromotionDto } from './dto/brand-promotion.dto.js';

/** B7 – a brand's promotions: honesty pre-check, logging and the performance report. */
@Controller('api/brand/promotions')
@UseGuards(BrandGuard)
export class BrandPromotionController {
  constructor(private readonly promotions: BrandPromotionService) {}

  @Get()
  list(@CurrentBrand() ctx: BrandContext) {
    return this.promotions.list(ctx);
  }

  @Get('listings')
  listings(@CurrentBrand() ctx: BrandContext) {
    return this.promotions.listingOptions(ctx);
  }

  /** Anyone on the team can run the pre-check; it saves nothing. */
  @Post('precheck')
  @HttpCode(200)
  precheck(@CurrentBrand() ctx: BrandContext, @Body() dto: BrandPromotionDto) {
    return this.promotions.precheck(ctx, dto);
  }

  @Post()
  @BrandAdminOnly()
  save(@CurrentBrand() ctx: BrandContext, @Body() dto: SaveBrandPromotionDto) {
    return this.promotions.save(ctx, dto);
  }

  @Get(':id/report')
  report(@CurrentBrand() ctx: BrandContext, @Param('id', ParseIntPipe) id: number) {
    return this.promotions.report(ctx, id);
  }
}
