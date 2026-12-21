import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, Roles, RolesGuard, SessionAuthGuard } from '../auth/guards/auth.guards.js';
import type { SessionUser } from '../auth/session-user.js';
import { UserRole } from '../entities/user.entity.js';
import { AdminHealthService } from './admin-health.service.js';
import { AdminUsersService } from './admin-users.service.js';
import { ChangeRoleDto, MASTER_TYPES, MasterDataDto, type MasterType, SetActiveDto, UserQueryDto } from './dto/admin.dto.js';
import { MasterDataService } from './master-data.service.js';

function masterType(value: string): MasterType {
  if (!(MASTER_TYPES as readonly string[]).includes(value)) throw new BadRequestException(`Unknown master data type "${value}". Use ${MASTER_TYPES.join(', ')}.`);
  return value as MasterType;
}

/** P9 admin dashboard: health metrics, master data and roles. Admin only. */
@Controller('api/admin')
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles(UserRole.Admin)
export class AdminController {
  constructor(
    private readonly health: AdminHealthService,
    private readonly masterData: MasterDataService,
    private readonly users: AdminUsersService,
  ) {}

  @Get('health')
  healthMetrics() {
    return this.health.health();
  }

  @Get('master/:type')
  list(@Param('type') type: string) {
    return this.masterData.list(masterType(type));
  }

  @Post('master/:type')
  create(@Param('type') type: string, @Body() dto: MasterDataDto, @CurrentUser() user: SessionUser) {
    return this.masterData.create(masterType(type), dto, user);
  }

  @Patch('master/:type/:id')
  update(@Param('type') type: string, @Param('id', ParseIntPipe) id: number, @Body() dto: MasterDataDto, @CurrentUser() user: SessionUser) {
    return this.masterData.update(masterType(type), id, dto, user);
  }

  @Post('master/:type/:id/active')
  @HttpCode(200)
  setActive(@Param('type') type: string, @Param('id', ParseIntPipe) id: number, @Body() dto: SetActiveDto, @CurrentUser() user: SessionUser) {
    return this.masterData.setActive(masterType(type), id, dto.active, dto.reason, user);
  }

  @Delete('master/:type/:id')
  remove(@Param('type') type: string, @Param('id', ParseIntPipe) id: number, @CurrentUser() user: SessionUser) {
    return this.masterData.remove(masterType(type), id, user);
  }

  @Get('users')
  listUsers(@Query() query: UserQueryDto) {
    return this.users.list(query.q, query.role);
  }

  @Post('users/:id/role')
  @HttpCode(200)
  changeRole(@Param('id', ParseIntPipe) id: number, @Body() dto: ChangeRoleDto, @CurrentUser() user: SessionUser) {
    return this.users.changeRole(user, id, dto.role, dto.reason);
  }
}

/** Active master data for every form (public: the submission form and filters need it). */
@Controller('api/master-data')
export class MasterDataOptionsController {
  constructor(private readonly masterData: MasterDataService) {}

  @Get('options')
  options() {
    return this.masterData.options();
  }
}
