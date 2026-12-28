import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, Roles, RolesGuard, SessionAuthGuard } from '../auth/guards/auth.guards.js';
import type { SessionUser } from '../auth/session-user.js';
import { UserRole } from '../entities/user.entity.js';
import { DiscountService } from './discount.service.js';
import { CheckDiscountDto } from './dto/check-discount.dto.js';
import { CreatePromotionDto } from './dto/promotion.dto.js';
import { PromotionService } from './promotion.service.js';

/** C3 – fake discount checker: custom "Was X, Now Y" claims and listed promotions. Reading is open to guests. */
@Controller('api')
export class DiscountController {
  constructor(
    private readonly discountService: DiscountService,
    private readonly promotionService: PromotionService,
  ) {}

  @Post('discount-check')
  @HttpCode(200)
  check(@Body() dto: CheckDiscountDto) {
    return this.discountService.check(dto);
  }

  /** Running promotions with their verdict. ?all=true includes past and future ones. */
  @Get('promotions')
  promotions(@Query('all') all?: string) {
    return this.promotionService.list(all !== 'true');
  }

  @Get('promotions/:id/check')
  checkPromotion(@Param('id', ParseIntPipe) id: number) {
    return this.promotionService.check(id);
  }

  @Post('promotions')
  @UseGuards(SessionAuthGuard, RolesGuard)
  @Roles(UserRole.Moderator, UserRole.BrandAdmin)
  createPromotion(@CurrentUser() user: SessionUser, @Body() dto: CreatePromotionDto) {
    return this.promotionService.create(user, dto);
  }
}
