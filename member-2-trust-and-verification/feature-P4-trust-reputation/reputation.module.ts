import { Module } from '@nestjs/common';
import { ReputationController } from './reputation.controller.js';
import { ReputationService } from './reputation.service.js';

/** P4 – contributor & source trust scoring (read side; TrustService writes the score). */
@Module({
  controllers: [ReputationController],
  providers: [ReputationService],
  exports: [ReputationService],
})
export class ReputationModule {}
