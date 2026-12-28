import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WatchlistService } from '../common/watchlist.service.js';
import { Listing, Product } from '../entities/catalog.entities.js';
import { WatchlistAlert } from '../entities/engagement.entities.js';
import { AnalyticsModule } from '../analytics/analytics.module.js';
import { NotificationModule } from '../notification/notification.module.js';
import { WatchlistAlertService } from './watchlist-alert.service.js';
import { WatchlistController } from './watchlist.controller.js';

/** C6 – watchlist and scheduled price-drop alerts. */
@Module({
  imports: [TypeOrmModule.forFeature([WatchlistAlert, Product, Listing]), NotificationModule, AnalyticsModule],
  controllers: [WatchlistController],
  providers: [WatchlistAlertService, WatchlistService],
})
export class WatchlistModule {}
