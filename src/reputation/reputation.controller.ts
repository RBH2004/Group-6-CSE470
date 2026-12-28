import { Controller, Get, UseGuards } from '@nestjs/common';
import { CurrentUser, SessionAuthGuard } from '../auth/guards/auth.guards.js';
import type { SessionUser } from '../auth/session-user.js';
import { ReputationService } from './reputation.service.js';

/** P4 – reputation levels, badges and source reliability. */
@Controller('api/reputation')
export class ReputationController {
  constructor(private readonly reputation: ReputationService) {}

  @Get('me')
  @UseGuards(SessionAuthGuard)
  me(@CurrentUser() user: SessionUser) {
    return this.reputation.profile(user.id);
  }

  @Get('leaderboard')
  leaderboard() {
    return this.reputation.leaderboard();
  }

  @Get('sources')
  sources() {
    return this.reputation.sourceScores();
  }

  @Get('rules')
  rules() {
    return this.reputation.rules();
  }
}
