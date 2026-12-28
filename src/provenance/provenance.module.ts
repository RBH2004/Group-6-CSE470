import { Module } from '@nestjs/common';
import { ReputationModule } from '../reputation/reputation.module.js';
import { ProvenanceController } from './provenance.controller.js';
import { ProvenanceService } from './provenance.service.js';

/** P8 – price provenance ("Why verified?"). The audit log itself lives in audit/. */
@Module({
  imports: [ReputationModule],
  controllers: [ProvenanceController],
  providers: [ProvenanceService],
})
export class ProvenanceModule {}
