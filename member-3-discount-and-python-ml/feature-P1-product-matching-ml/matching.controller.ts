import { Body, Controller, Get, HttpCode, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, Roles, RolesGuard, SessionAuthGuard } from '../auth/guards/auth.guards.js';
import type { SessionUser } from '../auth/session-user.js';
import { MatchStatus } from '../entities/governance.entities.js';
import { UserRole } from '../entities/user.entity.js';
import { ImportListingsDto, PreviewMatchDto } from './dto/matching.dto.js';
import { MatchingService } from './matching.service.js';

/** P1 – moderators and admins import store listings and see how they matched. Decisions are made in the moderation console. */
@Controller('api/matching')
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles(UserRole.Moderator)
export class MatchingController {
  constructor(private readonly matching: MatchingService) {}

  @Post('preview')
  @HttpCode(200)
  preview(@Body() dto: PreviewMatchDto) {
    return this.matching.preview(dto);
  }

  @Post('import')
  @HttpCode(200)
  import(@CurrentUser() user: SessionUser, @Body() dto: ImportListingsDto) {
    return this.matching.importListings(user, dto);
  }

  @Get('candidates')
  candidates(@Query('status') status?: string) {
    const valid = Object.values(MatchStatus).includes(status as MatchStatus) ? (status as MatchStatus) : undefined;
    return this.matching.list(valid);
  }

  @Get('evaluation')
  evaluation() {
    return this.matching.evaluation();
  }
}
