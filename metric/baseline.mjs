// Baseline (aktuální šampion): první vhodná alternativa podle SKU.
// Platná podle invariantů, ale nehledí na to, kolik kusů po přijetí zůstane.
export function chooseAlternative(products, { sku, quantity }) {
  const requested = products.find((product) => product.sku === sku);
  if (!requested) {
    return null;
  }
  const first = products
    .filter((product) => product.category === requested.category && product.sku !== sku && product.available >= quantity)
    .sort((left, right) => (left.sku < right.sku ? -1 : left.sku > right.sku ? 1 : 0))[0];
  return first ? { sku: first.sku, name: first.name, category: first.category, available: first.available } : null;
}
