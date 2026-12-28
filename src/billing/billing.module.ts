import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BrandAccessModule } from '../brand-access/brand-access.module.js';
import { Invoice, PaymentAttempt, Plan } from '../entities/brand.entities.js';
import { CompetitorTrack, OrderUpload, PriceFeedUpload } from '../entities/intelligence.entities.js';
import { NotificationModule } from '../notification/notification.module.js';
import { BillingController } from './billing.controller.js';
import { BillingService } from './billing.service.js';

/** B10 – brand subscription plans (Free / Pro), payment sandbox and invoices. */
@Module({
  imports: [BrandAccessModule, NotificationModule, TypeOrmModule.forFeature([Plan, PaymentAttempt, Invoice, CompetitorTrack, PriceFeedUpload, OrderUpload])],
  controllers: [BillingController],
  providers: [BillingService],
})
export class BillingModule {}
