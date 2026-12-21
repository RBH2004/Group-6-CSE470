import { Module } from '@nestjs/common';
import { AdminHealthService } from './admin-health.service.js';
import { AdminUsersService } from './admin-users.service.js';
import { AdminController, MasterDataOptionsController } from './admin.controller.js';
import { MasterDataService } from './master-data.service.js';

/** P9 – admin dashboard & master data. */
@Module({
  controllers: [AdminController, MasterDataOptionsController],
  providers: [AdminHealthService, MasterDataService, AdminUsersService],
  exports: [MasterDataService, AdminHealthService],
})
export class AdminModule {}
