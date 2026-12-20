import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BrandAccessModule } from '../brand-access/brand-access.module.js';
import { BrandApplication, BrandInvite } from '../entities/brand.entities.js';
import { NotificationModule } from '../notification/notification.module.js';
import { EvidenceStorageService } from '../submission/evidence-storage.service.js';
import { BrandApplicationController, BrandApprovalController, BrandWorkspaceController } from './brand-account.controller.js';
import { BrandApplicationService } from './brand-application.service.js';
import { BrandTeamService } from './brand-team.service.js';

/** B1 – brand verification (apply, admin approval) and the team workspace (invites, analysts). */
@Module({
  imports: [BrandAccessModule, NotificationModule, TypeOrmModule.forFeature([BrandApplication, BrandInvite])],
  controllers: [BrandApplicationController, BrandApprovalController, BrandWorkspaceController],
  providers: [BrandApplicationService, BrandTeamService, EvidenceStorageService],
})
export class BrandAccountModule {}
