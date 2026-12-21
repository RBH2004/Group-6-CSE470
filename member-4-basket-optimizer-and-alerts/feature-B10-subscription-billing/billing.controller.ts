import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import { BrandAdminOnly, CurrentBrand, type BrandContext } from '../brand-access/brand-context.js';
import { BrandGuard } from '../brand-access/brand.guard.js';
import { BillingService } from './billing.service.js';
import { UpgradeDto } from './dto/billing.dto.js';

/** B10 – plans, sandbox upgrade and invoices. Analysts can see the plan but not change it. */
@Controller('api/brand/billing')
@UseGuards(BrandGuard)
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get()
  overview(@CurrentBrand() ctx: BrandContext) {
    return this.billing.overview(ctx);
  }

  @Post('upgrade')
  @BrandAdminOnly()
  upgrade(@CurrentBrand() ctx: BrandContext, @Body() dto: UpgradeDto) {
    return this.billing.upgrade(ctx, dto);
  }

  @Post('downgrade')
  @HttpCode(200)
  @BrandAdminOnly()
  downgrade(@CurrentBrand() ctx: BrandContext) {
    return this.billing.downgrade(ctx);
  }

  @Get('invoices/:id')
  invoice(@CurrentBrand() ctx: BrandContext, @Param('id', ParseIntPipe) id: number) {
    return this.billing.invoice(ctx, id);
  }
}
