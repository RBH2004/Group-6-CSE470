import { BadRequestException, Injectable } from '@nestjs/common';
import { CatalogService } from '../catalog/catalog.service.js';
import { DiscountCheckService } from '../common/discount-check.service.js';
import { businessRules } from '../common/rules.config.js';
import type { CheckDiscountDto } from './dto/check-discount.dto.js';

/**
 * C3 – loads the product's verified prices of the last 30 days from the database
 * and hands them to the pure DiscountCheckService rule.
 */
@Injectable()
export class DiscountService {
  constructor(
    private readonly catalog: CatalogService,
    private readonly rule: DiscountCheckService,
  ) {}

  async check(dto: CheckDiscountDto) {
    if (dto.currentPrice > dto.claimedOriginalPrice) {
      throw new BadRequestException('The sale price is higher than the "was" price, so there is no discount to check.');
    }
    const variant = await this.catalog.resolveVariant(dto.productId, dto.variantId); // 404 / 400 for bad ids
    const history = await this.verifiedHistory(dto.productId, variant.id);
    return { variant, ...this.rule.evaluate(dto.claimedOriginalPrice, dto.currentPrice, history) };
  }

  /** Verified observations of the last 30 days (businessRules.inflationWindowDays). */
  verifiedHistory(productId: number, variantId?: number) {
    return this.catalog.getPriceHistory(productId, businessRules.inflationWindowDays, true, variantId);
  }
}
