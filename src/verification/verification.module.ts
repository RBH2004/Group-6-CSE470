import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PriceSubmission, VerificationVote } from '../entities/community.entities.js';
import { AnomalyModule } from '../anomaly/anomaly.module.js';
import { OutcomeModule } from '../submission/outcome.module.js';
import { VerificationController } from './verification.controller.js';
import { VerificationService } from './verification.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([PriceSubmission, VerificationVote]), OutcomeModule, AnomalyModule],
  controllers: [VerificationController],
  providers: [VerificationService],
})
export class VerificationModule {}
