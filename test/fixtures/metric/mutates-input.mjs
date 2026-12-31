// Testovací kandidát: řadí vstupní pole na místě. Vstup je zmrazený, takže to selže (I7).
export function chooseAlternative(products, { sku, quantity }) {
  const requested = products.find((product) => product.sku === sku);
  products.sort((left, right) => right.available - left.available);
  const best = products.find(
    (product) => product.category === requested.category && product.sku !== sku && product.available >= quantity
  );
  return best ? { ...best } : null;
}
