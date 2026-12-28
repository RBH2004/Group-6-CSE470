import { Injectable } from '@nestjs/common';
import { businessRules } from './rules.config.js';

export interface NormalizedPriceInput {
  price: number;
  quantity?: number;
  unit?: string;
  vat?: boolean;
  deliveryFee?: number;
  targetUnit?: string;
}

@Injectable()
export class PriceNormalizationService {
  normalizePrice(input: NormalizedPriceInput): {
    total: number;
    perUnit: number;
    unit: string;
    valid: boolean;
    message?: string;
  } {
    const quantity = Number(input.quantity ?? 1);
    const unit = input.unit ?? 'piece';
    const targetUnit = input.targetUnit ?? unit;
    const total = Number((input.price + (input.vat ? input.price * businessRules.vatRate : 0) + (input.deliveryFee ?? 0)).toFixed(2));
    const baseUnits = this.parseUnitToBase(unit);
    const targetBaseUnits = this.parseUnitToBase(targetUnit);

    if (baseUnits <= 0 || targetBaseUnits <= 0) {
      return { total, perUnit: total, unit: targetUnit, valid: false, message: 'Unsupported unit. Use a standard unit such as piece, g, kg, ml or l.' };
    }

    if (unit !== targetUnit && this.isMismatchedUnit(unit, targetUnit)) {
      return {
        total,
        perUnit: total,
        unit: targetUnit,
        valid: false,
        message: `Mismatched units: ${unit} cannot be converted to ${targetUnit} without a clear quantity conversion.`,
      };
    }

    const perUnit = total / (quantity * (baseUnits / targetBaseUnits));

    return {
      total: Number(total.toFixed(2)),
      perUnit: Number(perUnit.toFixed(2)),
      unit: targetUnit,
      valid: true,
    };
  }

  /**
   * C1 – price per standard unit, used to sort search results "cheapest first".
   * A 500 g pack for ৳60 and a 1 kg pack for ৳110 become ৳120/kg and ৳110/kg.
   * Mass is shown per kg, volume per litre, count per piece.
   */
  perUnitPrice(price: number, packQuantity: number, unitCode: string): { perUnit: number; perUnitLabel: string } | null {
    const dimension = this.dimensionOf(unitCode);
    const base = this.parseUnitToBase(unitCode);
    if (!dimension || base <= 0 || !(packQuantity > 0)) return null;
    const display = dimension === 'mass' ? { label: 'kg', base: 1000 } : dimension === 'volume' ? { label: 'l', base: 1000 } : { label: 'pcs', base: 1 };
    const amountInDisplayUnits = (packQuantity * base) / display.base;
    return { perUnit: Number((price / amountInDisplayUnits).toFixed(2)), perUnitLabel: display.label };
  }

  /**
   * P2 – reads a pack description: "2 x 500 g" -> { count: 2, amount: 500, unit: 'g' },
   * "1.25 L" -> { count: 1, amount: 1.25, unit: 'l' }, "6 pcs" -> { count: 6, amount: 1, unit: 'pcs' }.
   * Returns null when the text has no recognised unit.
   */
  parsePack(text: string): { count: number; amount: number; unit: string } | null {
    const cleaned = text.toLowerCase().replace(/×/g, 'x').replace(/litre|liter|ltr/g, 'l').replace(/grams?|gm\b/g, 'g').replace(/pieces?|pc\b/g, 'pcs').trim();
    const multi = cleaned.match(/^(\d+)\s*x\s*(\d+(?:\.\d+)?)\s*(kg|g|ml|l|pcs)$/);
    if (multi) return { count: Number(multi[1]), amount: Number(multi[2]), unit: multi[3] };
    const single = cleaned.match(/^(\d+(?:\.\d+)?)\s*(kg|g|ml|l|pcs)$/);
    if (single) return single[2] === 'pcs' ? { count: Number(single[1]), amount: 1, unit: 'pcs' } : { count: 1, amount: Number(single[1]), unit: single[2] };
    return null;
  }

  /**
   * P2 – one comparable figure for any offer: adds VAT when the shelf price excludes it,
   * adds the delivery fee, then divides by the total pack size (multipacks included).
   * Throws a readable message for unknown units or when `compareUnit` is a different dimension.
   */
  normalizeOffer(input: { price: number; pack: string; vatIncluded?: boolean; deliveryFee?: number; compareUnit?: string }) {
    if (!(input.price > 0)) throw new Error('Price must be greater than zero.');
    const pack = this.parsePack(input.pack);
    if (!pack) throw new Error(`Unrecognised pack size "${input.pack}". Use e.g. "500 g", "2 x 500 g", "1.25 L" or "6 pcs".`);
    if (input.compareUnit && this.dimensionOf(input.compareUnit) !== this.dimensionOf(pack.unit)) {
      throw new Error(`Mismatched units: ${pack.unit} (${this.dimensionOf(pack.unit)}) cannot be compared with ${input.compareUnit} (${this.dimensionOf(input.compareUnit) ?? 'unknown'}).`);
    }
    const vat = input.vatIncluded === false ? input.price * businessRules.vatRate : 0;
    const delivery = input.deliveryFee ?? 0;
    const total = Math.round((input.price + vat + delivery) * 100) / 100;
    const totalQuantity = pack.count * pack.amount;
    const unit = this.perUnitPrice(total, totalQuantity, pack.unit)!;
    return {
      pack,
      totalQuantity,
      unit: pack.unit,
      vatAdded: Math.round(vat * 100) / 100,
      deliveryFee: delivery,
      total,
      perUnit: unit.perUnit,
      perUnitLabel: unit.perUnitLabel,
      explanation: `৳${input.price}${vat ? ` + ৳${Math.round(vat * 100) / 100} VAT` : ''}${delivery ? ` + ৳${delivery} delivery` : ''} = ৳${total} for ${pack.count > 1 ? `${pack.count} × ` : ''}${pack.amount} ${pack.unit} -> ৳${unit.perUnit} per ${unit.perUnitLabel}`,
    };
  }

  /** mass, volume or count – used to stop comparing kilograms with litres. */
  dimensionOf(unit: string): 'mass' | 'volume' | 'count' | null {
    const code = this.unitCode(unit);
    if (code === 'g' || code === 'kg') return 'mass';
    if (code === 'ml' || code === 'l') return 'volume';
    if (code === 'pcs' || code === 'piece' || code === 'pack' || code === 'box') return 'count';
    return null;
  }

  /** "500g" -> "g", "1 kg" -> "kg", "ml" -> "ml". */
  private unitCode(unit: string): string {
    return unit.toLowerCase().trim().replace(/^[\d.\s]+/, '').trim();
  }

  /**
   * Size of `unit` in base units (g, ml or piece). "500g" -> 500, "kg" -> 1000, "ml" -> 1.
   * Bug fix: "ml" used to match the litre rule first and returned 1000.
   */
  private parseUnitToBase(unit: string): number {
    const amount = Number.parseFloat(unit.trim()) || 1;
    const code = this.unitCode(unit);
    const factors: Record<string, number> = { g: 1, kg: 1000, ml: 1, l: 1000, pcs: 1, piece: 1, pack: 1, box: 1 };
    return factors[code] !== undefined ? amount * factors[code] : 0;
  }

  private isMismatchedUnit(currentUnit: string, targetUnit: string): boolean {
    return this.dimensionOf(currentUnit) !== this.dimensionOf(targetUnit);
  }
}
