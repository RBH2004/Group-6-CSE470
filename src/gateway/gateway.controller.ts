import { Body, Controller, Delete, Get, Header, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { BrandAdminOnly, CurrentBrand, type BrandContext } from '../brand-access/brand-context.js';
import { BrandGuard } from '../brand-access/brand.guard.js';
import { UploadCsvDto } from '../brand-catalog/dto/brand-catalog.dto.js';
import { GatewayService } from './gateway.service.js';

/** B6 – gateway products from uploaded, anonymized order history. */
@Controller('api/brand/gateway')
@UseGuards(BrandGuard)
export class GatewayController {
  constructor(private readonly gateway: GatewayService) {}

  @Get()
  scores(@CurrentBrand() ctx: BrandContext, @Query('uploadId') uploadId?: string) {
    return this.gateway.scores(ctx, uploadId ? Number(uploadId) : undefined);
  }

  @Get('uploads')
  uploads(@CurrentBrand() ctx: BrandContext) {
    return this.gateway.uploadsList(ctx);
  }

  @Post('uploads')
  @BrandAdminOnly()
  upload(@CurrentBrand() ctx: BrandContext, @Body() dto: UploadCsvDto) {
    return this.gateway.upload(ctx, dto);
  }

  @Delete('uploads/:id')
  @BrandAdminOnly()
  remove(@CurrentBrand() ctx: BrandContext, @Param('id', ParseIntPipe) id: number) {
    return this.gateway.deleteUpload(ctx, id);
  }

  @Get('sample.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="order-history-sample.csv"')
  sample(@CurrentBrand() ctx: BrandContext) {
    return this.gateway.sampleCsv(ctx);
  }
}
