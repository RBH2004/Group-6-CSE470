import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { BrandAdminOnly, CurrentBrand, type BrandContext } from '../brand-access/brand-context.js';
import { BrandGuard } from '../brand-access/brand.guard.js';
import { ComplianceService } from './compliance.service.js';
import { UpdateViolationDto, UpsertMapRuleDto, ViolationQueryDto } from './dto/compliance.dto.js';

/** B4 – MAP / MSRP rules and violations for the logged-in brand. */
@Controller('api/brand/compliance')
@UseGuards(BrandGuard)
export class ComplianceController {
  constructor(private readonly compliance: ComplianceService) {}

  @Get('rules')
  rules(@CurrentBrand() ctx: BrandContext) {
    return this.compliance.listRules(ctx);
  }

  @Put('rules/:variantId')
  @BrandAdminOnly()
  upsert(@CurrentBrand() ctx: BrandContext, @Param('variantId', ParseIntPipe) variantId: number, @Body() dto: UpsertMapRuleDto) {
    return this.compliance.upsertRule(ctx, variantId, dto);
  }

  @Delete('rules/:variantId')
  @BrandAdminOnly()
  remove(@CurrentBrand() ctx: BrandContext, @Param('variantId', ParseIntPipe) variantId: number) {
    return this.compliance.deleteRule(ctx, variantId);
  }

  @Get('violations')
  violations(@CurrentBrand() ctx: BrandContext, @Query() query: ViolationQueryDto) {
    return this.compliance.list(ctx, query);
  }

  /** Acknowledge or resolve. Analysts may do this too: it is follow-up work, not a catalog change. */
  @Patch('violations/:id')
  update(@CurrentBrand() ctx: BrandContext, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateViolationDto) {
    return this.compliance.update(ctx, id, dto);
  }

  @Post('scan')
  @HttpCode(200)
  scan(@CurrentBrand() ctx: BrandContext) {
    return this.compliance.scan(ctx.brandId);
  }
}
