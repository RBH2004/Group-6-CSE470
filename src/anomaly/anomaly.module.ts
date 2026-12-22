import { Module } from '@nestjs/common';
import { OutcomeModule } from '../submission/outcome.module.js';
import { AnomalyController } from './anomaly.controller.js';
import { AnomalyService } from './anomaly.service.js';

/** P3 – suspicious price & manipulation detection (used by C4 submissions, C5 votes and the P6 console). */
@Module({
  imports: [OutcomeModule],
  controllers: [AnomalyController],
  providers: [AnomalyService],
  exports: [AnomalyService],
})
export class AnomalyModule {}
