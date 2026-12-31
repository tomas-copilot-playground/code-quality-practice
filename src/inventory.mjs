import { seedProducts } from "./catalog.mjs";
import { chooseAlternative } from "./alternatives.mjs";

function copyProduct({ sku, name, category, available }) {
  return { sku, name, category, available };
}

export function isValidReservationRequest(input) {
  return (
    input !== null &&
    typeof input === "object" &&
    !Array.isArray(input) &&
    typeof input.sku === "string" &&
    input.sku.length > 0 &&
    Number.isSafeInteger(input.quantity) &&
    input.quantity > 0
  );
}

export function createInventory(products = seedProducts()) {
  const items = new Map(products.map((product) => [product.sku, copyProduct(product)]));
  let lastReservation = 0;

  function listProducts() {
    return [...items.values()].map(copyProduct);
  }

  function reserve(input) {
    if (!isValidReservationRequest(input)) {
      return { status: 400, body: { error: "invalid request" } };
    }
    const item = items.get(input.sku);
    if (!item) {
      return { status: 404, body: { error: "unknown sku" } };
    }
    if (item.available < input.quantity) {
      const alternative = chooseAlternative(listProducts(), input);
      return { status: 409, body: { error: "insufficient stock", available: item.available } };
    }

    item.available -= input.quantity;
    lastReservation += 1;
    return {
      status: 201,
      body: {
        reservationId: `RSV-${String(lastReservation).padStart(4, "0")}`,
        sku: item.sku,
        quantity: input.quantity,
        remaining: item.available
      }
    };
  }

  return { listProducts, reserve };
}
