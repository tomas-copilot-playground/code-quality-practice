// Kandidát B: největší zásoba ve stejné kategorii, ale bez pravidla pro shodu.
// Očekávaný verdikt: ZAMÍTNUT (I6 – při shodné zásobě rozhoduje pořadí vstupu).
export function chooseAlternative(products, { sku, quantity }) {
  const requested = products.find((product) => product.sku === sku);
  if (!requested) {
    return null;
  }
  const best = products
    .filter((product) => product.category === requested.category && product.sku !== sku && product.available >= quantity)
    .sort((left, right) => right.available - left.available)[0];
  return best ? { sku: best.sku, name: best.name, category: best.category, available: best.available } : null;
}
