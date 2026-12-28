import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, SessionAuthGuard } from '../auth/guards/auth.guards.js';
import type { SessionUser } from '../auth/session-user.js';
import { VoteDto } from './dto/vote.dto.js';
import { VerificationService } from './verification.service.js';

/** C5 REST endpoints. The feed is public; voting needs a login. */
@Controller('api/verification')
export class VerificationController {
  constructor(private readonly verificationService: VerificationService) {}

  @Get()
  feed(@CurrentUser() user?: SessionUser) {
    return this.verificationService.feed(user);
  }

  @Post(':id/vote')
  @HttpCode(200)
  @UseGuards(SessionAuthGuard)
  vote(@Param('id', ParseIntPipe) id: number, @Body() dto: VoteDto, @CurrentUser() user: SessionUser) {
    return this.verificationService.castVote(user, id, dto.decision);
  }
}
