export const maxProductDiscount = 99.99;

export function salePricePence(regularPricePence: number, discountPercent: number) {
  const discountBasisPoints = Math.round(discountPercent * 100);
  return Math.round(regularPricePence * (10_000 - discountBasisPoints) / 10_000);
}
