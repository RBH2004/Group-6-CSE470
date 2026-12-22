import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, IsNumber, IsPositive, Min } from 'class-validator';
import { Roles, RolesGuard, SessionAuthGuard } from '../auth/guards/auth.guards.js';
import { UserRole } from '../entities/user.entity.js';
import { AnomalyService } from './anomaly.service.js';

export class CheckPriceDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  variantId: number;

  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  price: number;
}

/** P3 – moderators can run the scheduled scan on demand and test a price against the detector. */
@Controller('api/anomaly')
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles(UserRole.Moderator)
export class AnomalyController {
  constructor(private readonly anomaly: AnomalyService) {}

  @Post('scan')
  @HttpCode(200)
  scan() {
    return this.anomaly.scan();
  }

  @Post('check')
  @HttpCode(200)
  check(@Body() dto: CheckPriceDto) {
    return this.anomaly.assessVariantPrice(dto.variantId, dto.price);
  }
}
