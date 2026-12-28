import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Query, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { CurrentUser, Roles, RolesGuard, SessionAuthGuard } from '../auth/guards/auth.guards.js';
import type { SessionUser } from '../auth/session-user.js';
import { BrandAdminOnly, CurrentBrand, type BrandContext } from '../brand-access/brand-context.js';
import { BrandGuard } from '../brand-access/brand.guard.js';
import { businessRules } from '../common/rules.config.js';
import { ApplicationStatus } from '../entities/brand.entities.js';
import { UserRole } from '../entities/user.entity.js';
import type { UploadedEvidenceFile } from '../submission/evidence-storage.service.js';
import { BrandApplicationService } from './brand-application.service.js';
import { BrandTeamService } from './brand-team.service.js';
import { CreateBrandApplicationDto, DecideApplicationDto, InviteMemberDto } from './dto/brand-account.dto.js';

/** B1 – a customer applies for a brand account and sees invites addressed to them. */
@Controller('api/brand-applications')
@UseGuards(SessionAuthGuard)
export class BrandApplicationController {
  constructor(
    private readonly applications: BrandApplicationService,
    private readonly team: BrandTeamService,
  ) {}

  /** multipart/form-data: CreateBrandApplicationDto fields + one "licence" file (PDF/JPEG/PNG/WEBP, max 5 MB). */
  @Post()
  @UseInterceptors(FileInterceptor('licence', { limits: { fileSize: businessRules.maxEvidenceBytes, files: 1 } }))
  apply(@CurrentUser() user: SessionUser, @Body() dto: CreateBrandApplicationDto, @UploadedFile() licence?: UploadedEvidenceFile) {
    return this.applications.apply(user, dto, licence);
  }

  @Get('mine')
  mine(@CurrentUser() user: SessionUser) {
    return this.applications.mine(user.id);
  }

  @Get('invites')
  invites(@CurrentUser() user: SessionUser) {
    return this.team.myInvites(user);
  }

  @Post('invites/:token/accept')
  @HttpCode(200)
  accept(@CurrentUser() user: SessionUser, @Param('token') token: string) {
    return this.team.accept(user, token);
  }
}

/** B1 – Platform Admin approval queue. */
@Controller('api/admin/brand-applications')
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles(UserRole.Admin)
export class BrandApprovalController {
  constructor(private readonly applications: BrandApplicationService) {}

  @Get()
  list(@Query('status') status?: string) {
    return this.applications.listForAdmin(Object.values(ApplicationStatus).includes(status as ApplicationStatus) ? (status as ApplicationStatus) : undefined);
  }

  @Post(':id/decide')
  @HttpCode(200)
  decide(@CurrentUser() admin: SessionUser, @Param('id', ParseIntPipe) id: number, @Body() dto: DecideApplicationDto) {
    return this.applications.decide(admin, id, dto);
  }

  @Get(':id/licence')
  async licence(@Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const file = await this.applications.licenceFile(id);
    res.type(file.mimeType).sendFile(file.path);
  }
}

/** B1 – the verified brand's team workspace. Reading is open to analysts; changes are admin-only. */
@Controller('api/brand/workspace')
@UseGuards(BrandGuard)
export class BrandWorkspaceController {
  constructor(private readonly team: BrandTeamService) {}

  @Get()
  workspace(@CurrentBrand() ctx: BrandContext) {
    return this.team.workspace(ctx);
  }

  @Post('invites')
  @BrandAdminOnly()
  invite(@CurrentBrand() ctx: BrandContext, @Body() dto: InviteMemberDto) {
    return this.team.invite(ctx, dto.email);
  }

  @Delete('invites/:id')
  @BrandAdminOnly()
  revoke(@CurrentBrand() ctx: BrandContext, @Param('id', ParseIntPipe) id: number) {
    return this.team.revoke(ctx, id);
  }

  @Delete('members/:userId')
  @BrandAdminOnly()
  remove(@CurrentBrand() ctx: BrandContext, @Param('userId', ParseIntPipe) userId: number) {
    return this.team.removeMember(ctx, userId);
  }
}
