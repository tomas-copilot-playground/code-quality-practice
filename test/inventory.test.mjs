import assert from "node:assert/strict";
import test from "node:test";
import { seedProducts } from "../src/catalog.mjs";
import { createInventory, isValidReservationRequest } from "../src/inventory.mjs";

test("seed catalog matches the shared demo contract", () => {
  assert.deepEqual(
    seedProducts().map(({ sku, category, available }) => [sku, category, available]),
    [
      ["SKU-001", "audio", 0],
      ["SKU-002", "audio", 4],
      ["SKU-003", "phone", 0],
      ["SKU-004", "phone", 6],
      ["SKU-005", "watch", 0]
    ]
  );
  for (const product of seedProducts()) {
    assert.deepEqual(Object.keys(product), ["sku", "name", "category", "available"]);
    assert.ok(product.name.length > 0);
  }
});

test("seed and inventory snapshots are defensive copies", () => {
  seedProducts()[1].available = 99;
  const inventory = createInventory();
  inventory.listProducts()[1].available = 99;
  assert.equal(seedProducts()[1].available, 4);
  assert.equal(inventory.listProducts()[1].available, 4);
});

test("reserves stock, decrements it and issues sequential ids", () => {
  const inventory = createInventory();
  assert.deepEqual(inventory.reserve({ sku: "SKU-002", quantity: 3 }), {
    status: 201,
    body: { reservationId: "RSV-0001", sku: "SKU-002", quantity: 3, remaining: 1 }
  });
  assert.deepEqual(inventory.reserve({ sku: "SKU-004", quantity: 6 }), {
    status: 201,
    body: { reservationId: "RSV-0002", sku: "SKU-004", quantity: 6, remaining: 0 }
  });
  assert.equal(inventory.listProducts().find((product) => product.sku === "SKU-002").available, 1);
});

test("accepts only an object with a non-empty sku and a positive integer quantity", () => {
  for (const quantity of [1, 2, 6, 1000]) {
    assert.equal(isValidReservationRequest({ sku: "SKU-001", quantity }), true);
  }
  for (const input of [
    null,
    [],
    "SKU-001",
    {},
    { sku: "SKU-001" },
    { quantity: 1 },
    { sku: "", quantity: 1 },
    { sku: 1, quantity: 1 },
    { sku: "SKU-001", quantity: 0 },
    { sku: "SKU-001", quantity: -1 },
    { sku: "SKU-001", quantity: 1.5 },
    { sku: "SKU-001", quantity: "1" },
    { sku: "SKU-001", quantity: Number.MAX_SAFE_INTEGER + 1 },
    { sku: "SKU-001", quantity: Number.NaN },
    { sku: "SKU-001", quantity: Number.POSITIVE_INFINITY }
  ]) {
    assert.equal(isValidReservationRequest(input), false, JSON.stringify(input));
  }
});

test("rejected requests never change stock or consume a reservation id", () => {
  const inventory = createInventory();
  const before = inventory.listProducts();
  assert.deepEqual(inventory.reserve({ sku: "SKU-002", quantity: 0 }), {
    status: 400,
    body: { error: "invalid request" }
  });
  assert.deepEqual(inventory.reserve({ sku: "SKU-999", quantity: 1 }), {
    status: 404,
    body: { error: "unknown sku" }
  });
  assert.deepEqual(inventory.reserve({ sku: "SKU-002", quantity: 5 }), {
    status: 409,
    body: { error: "insufficient stock", available: 4 }
  });
  assert.deepEqual(inventory.listProducts(), before);
  assert.equal(inventory.reserve({ sku: "SKU-002", quantity: 1 }).body.reservationId, "RSV-0001");
});

test("validation runs before the sku lookup", () => {
  assert.equal(createInventory().reserve({ sku: "SKU-999", quantity: 0 }).status, 400);
});

test("separate inventories never share state", () => {
  const first = createInventory();
  first.reserve({ sku: "SKU-004", quantity: 6 });
  assert.equal(createInventory().listProducts().find((product) => product.sku === "SKU-004").available, 6);
});
