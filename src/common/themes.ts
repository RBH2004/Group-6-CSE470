/**
 * B8 – theme tagging for review and concern text shown to brands. Pure keyword lists,
 * kept separate from the ML sentiment label so a viva can explain both.
 */
export const THEMES: Record<string, string[]> = {
  price: ['price', 'cheap', 'cheaper', 'expensive', 'overpriced', 'cost', 'value', 'worth', 'taka', 'tk', 'afford', 'money'],
  discount: ['discount', 'sale', 'offer', 'deal', 'promo', 'promotion', 'coupon', 'mrp'],
  quality: ['quality', 'build', 'broke', 'broken', 'flimsy', 'durable', 'sturdy', 'solid', 'defect', 'damaged'],
  delivery: ['delivery', 'shipping', 'courier', 'late', 'arrived', 'deliver', 'package', 'packaging'],
  battery: ['battery', 'charge', 'charging', 'backup'],
  service: ['service', 'support', 'warranty', 'refund', 'return', 'staff', 'reply', 'invoice', 'retailer'],
  authenticity: ['fake', 'original', 'genuine', 'authentic', 'counterfeit', 'copy'],
  performance: ['fast', 'slow', 'lag', 'performance', 'speed', 'smooth', 'works', 'reliable'],
};

const words = (text: string) => text.toLowerCase().match(/[a-z]+/g) ?? [];

export function extractThemes(text: string): string[] {
  const tokens = new Set(words(text));
  return Object.entries(THEMES)
    .filter(([, keywords]) => keywords.some((k) => tokens.has(k)))
    .map(([theme]) => theme);
}

/** A "price-perception mention" is any text tagged with the price or discount theme. */
export function isPriceMention(text: string): boolean {
  const themes = extractThemes(text);
  return themes.includes('price') || themes.includes('discount');
}
