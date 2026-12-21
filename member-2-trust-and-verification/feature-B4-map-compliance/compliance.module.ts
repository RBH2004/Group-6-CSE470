import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BrandAccessModule } from '../brand-access/brand-access.module.js';
import { Listing, ProductVariant } from '../entities/catalog.entities.js';
import { MapRule, MapViolation } from '../entities/intelligence.entities.js';
import { NotificationModule } from '../notification/notification.module.js';
import { ComplianceController } from './compliance.controller.js';
import { ComplianceService } from './compliance.service.js';

/** B4 – cross-channel price compliance (MAP monitoring). */
@Module({
  imports: [BrandAccessModule, NotificationModule, TypeOrmModule.forFeature([MapRule, MapViolation, ProductVariant, Listing])],
  controllers: [ComplianceController],
  providers: [ComplianceService],
  exports: [ComplianceService],
})
export class ComplianceModule {}
