import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { CurrentBrand, type BrandContext } from '../brand-access/brand-context.js';
import { BrandGuard } from '../brand-access/brand.guard.js';
import { SimulateDto } from './dto/simulator.dto.js';
import { PricingSimulatorService } from './pricing-simulator.service.js';

/** B9 – what-if pricing simulator. A simulation saves nothing, so analysts can use it too. */
@Controller('api/brand/simulator')
@UseGuards(BrandGuard)
export class PricingSimulatorController {
  constructor(private readonly simulator: PricingSimulatorService) {}

  @Get('products')
  products(@CurrentBrand() ctx: BrandContext) {
    return this.simulator.productOptions(ctx);
  }

  @Post()
  @HttpCode(200)
  simulate(@CurrentBrand() ctx: BrandContext, @Body() dto: SimulateDto) {
    return this.simulator.simulate(ctx, dto);
  }
}
