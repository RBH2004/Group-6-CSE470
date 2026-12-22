import { Global, Module } from '@nestjs/common';
import { SentimentClient } from '../review/sentiment.client.js';
import { MlClient } from './ml.client.js';

/**
 * Clients for the Python service: SentimentClient (C7, C8, B8) and MlClient
 * (P1 matching, P3 anomaly detection, P5 forecast). Global so every feature module can use them.
 */
@Global()
@Module({
  providers: [SentimentClient, MlClient],
  exports: [SentimentClient, MlClient],
})
export class MlModule {}
