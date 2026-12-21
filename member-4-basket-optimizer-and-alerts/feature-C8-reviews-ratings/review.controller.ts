import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, Roles, RolesGuard, SessionAuthGuard } from '../auth/guards/auth.guards.js';
import type { SessionUser } from '../auth/session-user.js';
import { UserRole } from '../entities/user.entity.js';
import { ReportReviewDto, UpsertReviewDto } from './dto/review.dto.js';
import { ReviewService } from './review.service.js';

/** C8 – reviews of one product. Reading is public; writing needs a login. */
@Controller('api')
export class ReviewController {
  constructor(private readonly reviews: ReviewService) {}

  @Get('products/:productId/reviews')
  list(@Param('productId', ParseIntPipe) productId: number, @CurrentUser() user?: SessionUser) {
    return this.reviews.forProduct(productId, user?.id);
  }

  @Post('products/:productId/reviews')
  @UseGuards(SessionAuthGuard)
  upsert(@CurrentUser() user: SessionUser, @Param('productId', ParseIntPipe) productId: number, @Body() dto: UpsertReviewDto) {
    return this.reviews.upsert(user, productId, dto);
  }

  @Delete('products/:productId/reviews')
  @UseGuards(SessionAuthGuard)
  remove(@CurrentUser() user: SessionUser, @Param('productId', ParseIntPipe) productId: number) {
    return this.reviews.remove(user, productId);
  }

  /** C8 / B8: anonymized review sentiment for the logged-in brand account's products. */
  @Get('reviews/insights')
  @UseGuards(SessionAuthGuard, RolesGuard)
  @Roles(UserRole.BrandAdmin, UserRole.BrandAnalyst)
  async insights(@CurrentUser() user: SessionUser) {
    return this.reviews.brandInsightsForUser(user.id);
  }

  @Post('reviews/:id/report')
  @UseGuards(SessionAuthGuard)
  report(@CurrentUser() user: SessionUser, @Param('id', ParseIntPipe) id: number, @Body() dto: ReportReviewDto) {
    return this.reviews.report(user, id, dto);
  }
}

// Reported reviews are handled in the P6 moderation console (moderation/moderation.service.ts).
