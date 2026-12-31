// Kandidát A: ve stejné kategorii vybere položku s největší zásobou, shodu rozhodne ASCII pořadí SKU.
// Očekávaný verdikt: PŘIJAT (vyšší headroom, žádné porušené invarianty).
export function chooseAlternative(products, { sku, quantity }) {
  const requested = products.find((product) => product.sku === sku);
  if (!requested) {
    return null;
  }
  let best = null;
  for (const product of products) {
    if (product.category !== requested.category || product.sku === sku || product.available < quantity) {
      continue;
    }
    if (!best || product.available > best.available || (product.available === best.available && product.sku < best.sku)) {
      best = product;
    }
  }
  return best ? { sku: best.sku, name: best.name, category: best.category, available: best.available } : null;
}
