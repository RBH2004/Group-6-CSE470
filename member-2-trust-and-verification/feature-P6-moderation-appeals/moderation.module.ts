import { Module } from '@nestjs/common';
import { MatchingModule } from '../matching/matching.module.js';
import { NotificationModule } from '../notification/notification.module.js';
import { OutcomeModule } from '../submission/outcome.module.js';
import { AppealService } from './appeal.service.js';
import { ModerationController, MyDecisionsController } from './moderation.controller.js';
import { ModerationService } from './moderation.service.js';

/** P6 – moderation & dispute console (flags, reported reviews, escalated concerns, matches, appeals). */
@Module({
  imports: [OutcomeModule, MatchingModule, NotificationModule],
  controllers: [ModerationController, MyDecisionsController],
  providers: [ModerationService, AppealService],
})
export class ModerationModule {}
