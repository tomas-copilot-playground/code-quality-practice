// Kandidát D: nejmenší postačující zásoba ve stejné kategorii („doprodat zbytky“).
// Invarianty drží, ale očekávaný verdikt je ZAMÍTNUT (headroom je horší než baseline).
export function chooseAlternative(products, { sku, quantity }) {
  const requested = products.find((product) => product.sku === sku);
  if (!requested) {
    return null;
  }
  const best = products
    .filter((product) => product.category === requested.category && product.sku !== sku && product.available >= quantity)
    .sort((left, right) => left.available - right.available || (left.sku < right.sku ? -1 : 1))[0];
  return best ? { sku: best.sku, name: best.name, category: best.category, available: best.available } : null;
}
