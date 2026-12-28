import { describe, expect, it } from 'vitest';
import { PriceNormalizationService } from './price-normalization.service.js';

describe('PriceNormalizationService', () => {
  const service = new PriceNormalizationService();

  it('normalizes a multipack to a per-unit rate without mismatch errors', () => {
    const result = service.normalizePrice({ price: 1200, quantity: 2, unit: '500g', targetUnit: '500g' });
    expect(result.valid).toBe(true);
    expect(result.perUnit).toBe(600);
  });

  it('compares 2 x 500 g with a 1 kg pack per kilogram (SRS C1 test case)', () => {
    const twoHalfKilos = service.normalizePrice({ price: 130, quantity: 2, unit: '500g', targetUnit: 'kg' });
    const oneKilo = service.normalizePrice({ price: 120, quantity: 1, unit: 'kg', targetUnit: 'kg' });
    expect(twoHalfKilos.perUnit).toBe(130);
    expect(oneKilo.perUnit).toBe(120);
  });

  it('gives price per kg, per litre and per piece', () => {
    expect(service.perUnitPrice(60, 500, 'g')).toEqual({ perUnit: 120, perUnitLabel: 'kg' });
    expect(service.perUnitPrice(110, 1, 'kg')).toEqual({ perUnit: 110, perUnitLabel: 'kg' });
    expect(service.perUnitPrice(90, 500, 'ml')).toEqual({ perUnit: 180, perUnitLabel: 'l' });
    expect(service.perUnitPrice(30000, 1, 'pcs')).toEqual({ perUnit: 30000, perUnitLabel: 'pcs' });
  });

  it('refuses to convert grams to litres', () => {
    expect(service.normalizePrice({ price: 100, unit: 'g', targetUnit: 'l' }).valid).toBe(false);
  });
});
