import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ExportRecord, Plan, Subscription } from '../entities/brand.entities.js';
import { Brand } from '../entities/catalog.entities.js';
import { User } from '../entities/user.entity.js';
import { BrandGuard } from './brand.guard.js';
import { PlanService } from './plan.service.js';

/**
 * Shared by every brand feature module: the BrandGuard (B1 access rule) and the
 * PlanService (B10 limits). Re-exports the repositories the guard needs.
 */
@Module({
  imports: [TypeOrmModule.forFeature([User, Brand, Plan, Subscription, ExportRecord])],
  providers: [BrandGuard, PlanService],
  exports: [BrandGuard, PlanService, TypeOrmModule],
})
export class BrandAccessModule {}
