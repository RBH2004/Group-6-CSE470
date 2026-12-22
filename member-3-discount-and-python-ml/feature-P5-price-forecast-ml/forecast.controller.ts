import { Controller, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, Roles, RolesGuard, SessionAuthGuard } from '../auth/guards/auth.guards.js';
import type { SessionUser } from '../auth/session-user.js';
import { UserRole } from '../entities/user.entity.js';
import { ForecastService } from './forecast.service.js';

/** P5 – forecasts are public on the product page; refreshing them is an admin action. */
@Controller('api')
export class ForecastController {
  constructor(private readonly forecasts: ForecastService) {}

  @Get('products/:slug/forecast')
  forProduct(@Param('slug') slug: string) {
    return this.forecasts.forProduct(slug);
  }

  @Get('forecasts/summary')
  summary() {
    return this.forecasts.summary();
  }

  @Post('forecasts/refresh')
  @HttpCode(200)
  @UseGuards(SessionAuthGuard, RolesGuard)
  @Roles(UserRole.Admin)
  refresh(@CurrentUser() user: SessionUser) {
    return this.forecasts.refreshAll({ id: user.id, role: user.role });
  }
}
