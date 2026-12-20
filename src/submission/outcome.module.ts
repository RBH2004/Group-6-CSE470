import { Module } from '@nestjs/common';
import { TrustService } from '../common/trust.service.js';
import { SubmissionOutcomeService } from './submission-outcome.service.js';

/**
 * Verified / Rejected / Under review transitions + trust updates, shared by
 * C4 submissions, C5 voting, P3 anomaly detection and the P6 moderation console.
 */
@Module({
  providers: [SubmissionOutcomeService, TrustService],
  exports: [SubmissionOutcomeService, TrustService],
})
export class OutcomeModule {}
