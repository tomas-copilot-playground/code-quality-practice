// Synthetic seed catalog. Every restart starts again from these values.
const seed = Object.freeze([
  Object.freeze({ sku: "SKU-001", name: "Sluchátka Vltava ANC", category: "audio", available: 0 }),
  Object.freeze({ sku: "SKU-002", name: "Sluchátka Morava Lite", category: "audio", available: 4 }),
  Object.freeze({ sku: "SKU-003", name: "Telefon Sněžka 5G", category: "phone", available: 0 }),
  Object.freeze({ sku: "SKU-004", name: "Telefon Ještěd Mini", category: "phone", available: 6 }),
  Object.freeze({ sku: "SKU-005", name: "Hodinky Šumava Sport", category: "watch", available: 0 })
]);

export function seedProducts() {
  return seed.map((product) => ({ ...product }));
}
