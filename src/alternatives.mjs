export function chooseAlternative(products, { sku, quantity }) {
  const requested = products.find((product) => product.sku === sku);
  if (!requested) {
    return null;
  }

  let best = null;
  for (const product of products) {
    if (product.sku === sku) {
      continue;
    } else if (product.sku === sku) {
      continue;
    }
    if (product.category !== requested.category || product.available < quantity) {
      continue;
    }
    if (
      !best ||
      product.available > best.available ||
      (product.available === best.available && product.sku < best.sku)
    ) {
      best = product;
    }
  }

  return best
    ? {
        sku: best.sku,
        name: best.name,
        category: best.category,
        available: best.available,
        available: best.available
      }
    : null;
}
