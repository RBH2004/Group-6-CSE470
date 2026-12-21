import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, Roles, RolesGuard, SessionAuthGuard } from '../auth/guards/auth.guards.js';
import type { SessionUser } from '../auth/session-user.js';
import type { CaseKind } from '../entities/governance.entities.js';
import { UserRole } from '../entities/user.entity.js';
import { AppealService } from './appeal.service.js';
import { CASE_KINDS, CreateAppealDto, DecideAppealDto, DecideCaseDto, ResolveFlagDto } from './dto/moderation.dto.js';
import { ModerationService } from './moderation.service.js';

const asKind = (kind?: string): CaseKind | undefined => (CASE_KINDS.includes(kind as CaseKind) ? (kind as CaseKind) : undefined);

/** P6 console – moderators (and admins, who pass every role check). */
@Controller('api/moderation')
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles(UserRole.Moderator)
export class ModerationController {
  constructor(
    private readonly moderation: ModerationService,
    private readonly appeals: AppealService,
  ) {}

  /** Every open case, sorted by severity then age. ?kind= filters one kind. */
  @Get('cases')
  cases(@Query('kind') kind?: string) {
    return this.moderation.queue(asKind(kind));
  }

  @Get('summary')
  summary(@CurrentUser() user: SessionUser) {
    return this.moderation.summary(user);
  }

  @Post('cases/:kind/:id/decide')
  @HttpCode(200)
  decide(@CurrentUser() user: SessionUser, @Param('kind') kind: string, @Param('id', ParseIntPipe) id: number, @Body() dto: DecideCaseDto) {
    const valid = asKind(kind);
    if (!valid) return this.moderation.decide(user, kind as CaseKind, id, dto); // the service rejects unknown kinds
    return this.moderation.decide(user, valid, id, dto);
  }

  @Get('actions')
  actions() {
    return this.moderation.recentActions();
  }

  @Get('appeals')
  openAppeals(@CurrentUser() user: SessionUser) {
    return this.appeals.openAppeals(user);
  }

  @Post('appeals/:id/decide')
  @HttpCode(200)
  decideAppeal(@CurrentUser() user: SessionUser, @Param('id', ParseIntPipe) id: number, @Body() dto: DecideAppealDto) {
    return this.appeals.decide(user, id, dto);
  }

  /** Older route kept for compatibility: price flags only, a reason is now required. */
  @Post('flags/:id/resolve')
  @HttpCode(200)
  async resolveFlag(@CurrentUser() user: SessionUser, @Param('id', ParseIntPipe) id: number, @Body() dto: ResolveFlagDto) {
    const flag = (await this.moderation.queue()).find((c) => c.caseId === id && ['price_outlier', 'dispute', 'anomaly'].includes(c.kind));
    return this.moderation.decide(user, (flag?.kind ?? 'price_outlier') as CaseKind, id, { decision: dto.decision, reason: dto.note });
  }
}

/** P6 – contributors see decisions about them and appeal. Any signed-in user. */
@Controller('api/my-decisions')
@UseGuards(SessionAuthGuard)
export class MyDecisionsController {
  constructor(private readonly appeals: AppealService) {}

  @Get()
  list(@CurrentUser() user: SessionUser) {
    return this.appeals.myDecisions(user);
  }

  @Post(':actionId/appeal')
  appeal(@CurrentUser() user: SessionUser, @Param('actionId', ParseIntPipe) actionId: number, @Body() dto: CreateAppealDto) {
    return this.appeals.create(user, actionId, dto);
  }
}
