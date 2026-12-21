import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, Roles, RolesGuard, SessionAuthGuard } from '../auth/guards/auth.guards.js';
import type { SessionUser } from '../auth/session-user.js';
import { UserRole } from '../entities/user.entity.js';
import { CreateAlertDto, UpdateAlertDto } from './dto/watchlist.dto.js';
import { WatchlistAlertService } from './watchlist-alert.service.js';

/** C6 – a customer's watchlist. All routes need a login. */
@Controller('api/watchlist')
@UseGuards(SessionAuthGuard)
export class WatchlistController {
  constructor(private readonly watchlist: WatchlistAlertService) {}

  @Get()
  list(@CurrentUser() user: SessionUser) {
    return this.watchlist.list(user.id);
  }

  @Post()
  create(@CurrentUser() user: SessionUser, @Body() dto: CreateAlertDto) {
    return this.watchlist.create(user.id, dto);
  }

  /** Edit the target / percentage, or pause and resume with { active: false | true }. */
  @Patch(':id')
  update(@CurrentUser() user: SessionUser, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateAlertDto) {
    return this.watchlist.update(user.id, id, dto);
  }

  @Delete(':id')
  remove(@CurrentUser() user: SessionUser, @Param('id', ParseIntPipe) id: number) {
    return this.watchlist.remove(user.id, id);
  }

  /** Runs the 15-minute cron check immediately (for the demo). Moderators / admins only. */
  @Post('run-check')
  @HttpCode(200)
  @UseGuards(RolesGuard)
  @Roles(UserRole.Moderator)
  runCheck() {
    return this.watchlist.checkAll();
  }
}
