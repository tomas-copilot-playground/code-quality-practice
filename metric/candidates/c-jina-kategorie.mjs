// Kandidát C: největší zásoba napříč všemi kategoriemi.
// Metrika by vzrostla, ale očekávaný verdikt je ZAMÍTNUT (I1/I5 – jiná kategorie porušuje kontrakt).
export function chooseAlternative(products, { sku, quantity }) {
  const best = products
    .filter((product) => product.sku !== sku && product.available >= quantity)
    .sort((left, right) => right.available - left.available || (left.sku < right.sku ? -1 : 1))[0];
  return best ? { sku: best.sku, name: best.name, category: best.category, available: best.available } : null;
}
