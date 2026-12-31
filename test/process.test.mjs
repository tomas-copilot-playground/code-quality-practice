import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { seedProducts } from "../src/catalog.mjs";
import { DEFAULT_HOST, DEFAULT_PORT, parsePort } from "../src/server.mjs";

const entry = fileURLToPath(new URL("../src/server.mjs", import.meta.url));

async function startProcess() {
  const child = spawn(process.execPath, [entry], {
    env: { ...process.env, PORT: "0" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let output = "";
  child.stdout.setEncoding("utf8");
  for await (const chunk of child.stdout) {
    output += chunk;
    const match = output.match(/http:\/\/([\d.]+):(\d+)/);
    if (match) {
      return { child, host: match[1], baseUrl: `http://${match[1]}:${match[2]}` };
    }
  }
  throw new Error(`server did not start: ${output}`);
}

async function stopProcess(child) {
  child.kill();
  await once(child, "exit");
}

test("defaults to port 4311 on 127.0.0.1 and validates PORT", () => {
  assert.equal(DEFAULT_PORT, 4311);
  assert.equal(DEFAULT_HOST, "127.0.0.1");
  assert.equal(parsePort(undefined), 4311);
  assert.equal(parsePort(""), 4311);
  assert.equal(parsePort("0"), 0);
  assert.equal(parsePort("8080"), 8080);
  for (const invalid of ["abc", "-1", "65536", "1.5"]) {
    assert.throws(() => parsePort(invalid), /PORT must be an integer/);
  }
});

test("npm start entry binds to loopback and a restart resets the data", async () => {
  const first = await startProcess();
  try {
    assert.equal(first.host, "127.0.0.1");
    const response = await fetch(`${first.baseUrl}/reservations`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sku: "SKU-004", quantity: 6 })
    });
    assert.equal(response.status, 201);
  } finally {
    await stopProcess(first.child);
  }

  const second = await startProcess();
  try {
    const { products } = await fetch(`${second.baseUrl}/products`).then((response) => response.json());
    assert.deepEqual(products, seedProducts());
  } finally {
    await stopProcess(second.child);
  }
});
