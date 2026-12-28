import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { BrandAdminOnly, CurrentBrand, type BrandContext } from '../brand-access/brand-context.js';
import { BrandGuard } from '../brand-access/brand.guard.js';
import { BenchmarkService } from './benchmark.service.js';
import { BenchmarkQueryDto, TrackCompetitorDto } from './dto/benchmark.dto.js';

/** B3 – competitor price benchmarking. */
@Controller('api/brand/benchmark')
@UseGuards(BrandGuard)
export class BenchmarkController {
  constructor(private readonly benchmark: BenchmarkService) {}

  @Get()
  overview(@CurrentBrand() ctx: BrandContext) {
    return this.benchmark.overview(ctx);
  }

  @Get('products/:id/suggestions')
  suggestions(@CurrentBrand() ctx: BrandContext, @Param('id', ParseIntPipe) id: number) {
    return this.benchmark.suggestions(ctx, id);
  }

  @Get('products/:id')
  detail(@CurrentBrand() ctx: BrandContext, @Param('id', ParseIntPipe) id: number, @Query() query: BenchmarkQueryDto) {
    return this.benchmark.benchmark(ctx, id, query.days ?? 90);
  }

  @Post('competitors')
  @BrandAdminOnly()
  track(@CurrentBrand() ctx: BrandContext, @Body() dto: TrackCompetitorDto) {
    return this.benchmark.track(ctx, dto);
  }

  @Delete('competitors/:trackId')
  @BrandAdminOnly()
  untrack(@CurrentBrand() ctx: BrandContext, @Param('trackId', ParseIntPipe) trackId: number) {
    return this.benchmark.untrack(ctx, trackId);
  }
}
