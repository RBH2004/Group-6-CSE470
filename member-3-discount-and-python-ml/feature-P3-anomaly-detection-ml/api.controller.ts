import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiService } from './api.service.js';

/**
 * Health check and the Python service bridge. Each customer feature has its own
 * controller (CatalogController, DiscountController, WatchlistController, …).
 */
@Controller('api')
export class ApiController {
  constructor(private readonly apiService: ApiService) {}

  @Get('health')
  health() {
    return {
      status: 'ok',
      service: 'BrandTruth NestJS REST API',
      database: (process.env.DB_TYPE ?? 'sqlite').toLowerCase(),
      timestamp: new Date().toISOString(),
    };
  }

  // --- Python ML service endpoints ---
  @Get('python/status')
  pythonStatus() {
    return this.apiService.checkPythonHealth();
  }

  @Post('python/predict-discount')
  predictDiscount(@Body() body: { claimedOriginalPrice: number; currentPrice: number; history?: any[]; productId?: number }) {
    return this.apiService.predictFakeDiscountWithPython(Number(body.claimedOriginalPrice), Number(body.currentPrice), body.history, body.productId ? Number(body.productId) : undefined);
  }
}
