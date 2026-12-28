import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AnomalyModule } from '../anomaly/anomaly.module.js';
import { Listing, ProductVariant, Store } from '../entities/catalog.entities.js';
import { Evidence, PriceSubmission } from '../entities/community.entities.js';
import { EvidenceStorageService } from './evidence-storage.service.js';
import { OutcomeModule } from './outcome.module.js';
import { SubmissionController } from './submission.controller.js';
import { SubmissionService } from './submission.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([PriceSubmission, Evidence, ProductVariant, Store, Listing]), OutcomeModule, AnomalyModule],
  controllers: [SubmissionController],
  providers: [SubmissionService, EvidenceStorageService],
  exports: [OutcomeModule],
})
export class SubmissionModule {}
