import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, Roles, RolesGuard, SessionAuthGuard } from '../auth/guards/auth.guards.js';
import type { SessionUser } from '../auth/session-user.js';
import { ConcernStatus } from '../entities/engagement.entities.js';
import { UserRole } from '../entities/user.entity.js';
import { ConcernService } from './concern.service.js';
import { ConcernReplyDto, CreateConcernDto, RateConcernDto } from './dto/concern.dto.js';

/** C7 – concern threads. Who sees what is decided in ConcernService by the user's role. */
@Controller('api/concerns')
@UseGuards(SessionAuthGuard)
export class ConcernController {
  constructor(private readonly concerns: ConcernService) {}

  @Get()
  list(@CurrentUser() user: SessionUser, @Query('status') status?: ConcernStatus) {
    return this.concerns.list(user, Object.values(ConcernStatus).includes(status as ConcernStatus) ? status : undefined);
  }

  @Post()
  @UseGuards(RolesGuard)
  @Roles(UserRole.Customer)
  create(@CurrentUser() user: SessionUser, @Body() dto: CreateConcernDto) {
    return this.concerns.create(user, dto);
  }

  /** Runs the hourly 5-day escalation job now (for the demo). Moderators / admins only. */
  @Post('run-escalation')
  @HttpCode(200)
  @UseGuards(RolesGuard)
  @Roles(UserRole.Moderator)
  runEscalation() {
    return this.concerns.escalateOverdue();
  }

  @Get(':id')
  thread(@CurrentUser() user: SessionUser, @Param('id', ParseIntPipe) id: number) {
    return this.concerns.thread(user, id);
  }

  @Post(':id/messages')
  reply(@CurrentUser() user: SessionUser, @Param('id', ParseIntPipe) id: number, @Body() dto: ConcernReplyDto) {
    return this.concerns.reply(user, id, dto);
  }

  @Post(':id/resolve')
  @HttpCode(200)
  resolve(@CurrentUser() user: SessionUser, @Param('id', ParseIntPipe) id: number) {
    return this.concerns.resolve(user, id);
  }

  @Post(':id/rating')
  @HttpCode(200)
  rate(@CurrentUser() user: SessionUser, @Param('id', ParseIntPipe) id: number, @Body() dto: RateConcernDto) {
    return this.concerns.rate(user, id, dto);
  }
}
