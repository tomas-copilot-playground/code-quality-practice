import assert from "node:assert/strict";
import test from "node:test";
import { seedProducts } from "../src/catalog.mjs";
import { MAX_BODY_BYTES } from "../src/server.mjs";
import { getProducts, postReservation, withServer } from "./helpers.mjs";

test("GET /health reports ready as JSON", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/health`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8");
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("access-control-allow-origin"), null);
    assert.deepEqual(await response.json(), { status: "ready" });
  });
});

test("GET /products returns the full synthetic catalog in UTF-8", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/products?ignored=1`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { products: seedProducts() });
  });
});

test("POST /reservations creates a reservation and /products shows the new stock", async () => {
  await withServer(async (baseUrl) => {
    assert.deepEqual(await postReservation(baseUrl, { sku: "SKU-004", quantity: 2 }), {
      status: 201,
      body: { reservationId: "RSV-0001", sku: "SKU-004", quantity: 2, remaining: 4 }
    });
    const products = await getProducts(baseUrl);
    assert.equal(products.find((product) => product.sku === "SKU-004").available, 4);
  });
});

test("409 returns the requested item's available quantity and changes nothing", async () => {
  await withServer(async (baseUrl) => {
    const before = await getProducts(baseUrl);
    assert.deepEqual(await postReservation(baseUrl, { sku: "SKU-001", quantity: 1 }), {
      status: 409,
      body: { error: "insufficient stock", available: 0 }
    });
    assert.deepEqual(await getProducts(baseUrl), before);
  });
});

test("409 omits an alternative when none can cover the request", async () => {
  await withServer(async (baseUrl) => {
    const before = await getProducts(baseUrl);
    for (const [request, available] of [
      [{ sku: "SKU-005", quantity: 1 }, 0],
      [{ sku: "SKU-002", quantity: 5 }, 4],
      [{ sku: "SKU-001", quantity: 5 }, 0],
      [{ sku: "SKU-003", quantity: 7 }, 0]
    ]) {
      assert.deepEqual(await postReservation(baseUrl, request), {
        status: 409,
        body: { error: "insufficient stock", available }
      });
    }
    assert.deepEqual(await getProducts(baseUrl), before);
  });
});

test("invalid requests return 400 invalid request without mutation", async () => {
  await withServer(async (baseUrl) => {
    const before = await getProducts(baseUrl);
    for (const body of [
      "{",
      "",
      "null",
      "[]",
      '"SKU-002"',
      JSON.stringify({ sku: "SKU-002" }),
      JSON.stringify({ sku: "SKU-002", quantity: 0 }),
      JSON.stringify({ sku: "SKU-002", quantity: -2 }),
      JSON.stringify({ sku: "SKU-002", quantity: 1.5 }),
      JSON.stringify({ sku: "SKU-002", quantity: "1" }),
      JSON.stringify({ sku: 2, quantity: 1 }),
      JSON.stringify({ sku: "", quantity: 1 })
    ]) {
      assert.deepEqual(await postReservation(baseUrl, body), {
        status: 400,
        body: { error: "invalid request" }
      }, body);
    }
    assert.deepEqual(await getProducts(baseUrl), before);
  });
});

test("unknown sku returns 404 unknown sku without mutation", async () => {
  await withServer(async (baseUrl) => {
    const before = await getProducts(baseUrl);
    assert.deepEqual(await postReservation(baseUrl, { sku: "SKU-404", quantity: 1 }), {
      status: 404,
      body: { error: "unknown sku" }
    });
    assert.deepEqual(await getProducts(baseUrl), before);
  });
});

test("unknown routes, wrong methods and oversized bodies get explicit JSON errors", async () => {
  await withServer(async (baseUrl) => {
    const missing = await fetch(`${baseUrl}/stock`);
    assert.equal(missing.status, 404);
    assert.deepEqual(await missing.json(), { error: "not found" });

    const wrongMethod = await fetch(`${baseUrl}/reservations`);
    assert.equal(wrongMethod.status, 405);
    assert.equal(wrongMethod.headers.get("allow"), "POST");
    assert.deepEqual(await wrongMethod.json(), { error: "method not allowed" });

    const before = await getProducts(baseUrl);
    const oversized = JSON.stringify({ sku: "SKU-002", quantity: 1, padding: "x".repeat(MAX_BODY_BYTES) });
    assert.deepEqual(await postReservation(baseUrl, oversized), {
      status: 413,
      body: { error: "request too large" }
    });
    assert.deepEqual(await getProducts(baseUrl), before);
  });
});

test("concurrent reservations never oversell and every id is unique", async () => {
  await withServer(async (baseUrl) => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () => postReservation(baseUrl, { sku: "SKU-002", quantity: 1 }))
    );
    const created = results.filter((result) => result.status === 201);
    const conflicts = results.filter((result) => result.status === 409);
    assert.equal(created.length, 4);
    assert.equal(conflicts.length, 6);
    assert.equal(new Set(created.map((result) => result.body.reservationId)).size, 4);
    assert.deepEqual(created.map((result) => result.body.remaining).sort(), [0, 1, 2, 3]);
    for (const conflict of conflicts) {
      assert.deepEqual(conflict.body, { error: "insufficient stock", available: 0 });
    }
    assert.equal((await getProducts(baseUrl)).find((product) => product.sku === "SKU-002").available, 0);
  });
});

test("concurrent mixed traffic keeps stock equal to seed minus created reservations", async () => {
  await withServer(async (baseUrl) => {
    const requests = [];
    for (let index = 0; index < 24; index += 1) {
      const sku = ["SKU-002", "SKU-004", "SKU-001", "SKU-404"][index % 4];
      requests.push({ sku, quantity: (index % 3) + 1 });
    }
    requests.push({ sku: "SKU-004", quantity: 0 });
    const results = await Promise.all(requests.map((request) => postReservation(baseUrl, request)));

    const reserved = new Map();
    for (const [index, result] of results.entries()) {
      assert.ok([201, 400, 404, 409].includes(result.status));
      if (result.status === 201) {
        const { sku, quantity } = requests[index];
        reserved.set(sku, (reserved.get(sku) ?? 0) + quantity);
      }
    }
    for (const product of await getProducts(baseUrl)) {
      const seed = seedProducts().find((item) => item.sku === product.sku);
      assert.ok(product.available >= 0);
      assert.equal(product.available, seed.available - (reserved.get(product.sku) ?? 0), product.sku);
    }
  });
});

test("a deterministic request sequence preserves the stock invariants", async () => {
  await withServer(async (baseUrl) => {
    let seed = 4102;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed;
    };
    for (let step = 0; step < 60; step += 1) {
      const before = await getProducts(baseUrl);
      const sku = ["SKU-001", "SKU-002", "SKU-003", "SKU-004", "SKU-005"][next() % 5];
      const quantity = (next() % 4) + 1;
      const result = await postReservation(baseUrl, { sku, quantity });
      const after = await getProducts(baseUrl);
      const previous = before.find((product) => product.sku === sku).available;
      const current = after.find((product) => product.sku === sku).available;
      if (result.status === 201) {
        assert.equal(current, previous - quantity);
        assert.equal(result.body.remaining, current);
      } else {
        assert.equal(result.status, 409);
        assert.ok(previous < quantity);
        assert.equal(result.body.available, previous);
        assert.deepEqual(after, before);
      }
      assert.ok(after.every((product) => product.available >= 0));
    }
  });
});

test("each server instance starts from fresh synthetic data", async () => {
  await withServer(async (baseUrl) => {
    await postReservation(baseUrl, { sku: "SKU-004", quantity: 6 });
  });
  await withServer(async (baseUrl) => {
    assert.deepEqual(await getProducts(baseUrl), seedProducts());
  });
});
