import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { createInventory } from "./inventory.mjs";

export const DEFAULT_PORT = 4311;
export const DEFAULT_HOST = "127.0.0.1";
export const MAX_BODY_BYTES = 16 * 1024;

const routes = new Map([
  ["/health", "GET"],
  ["/products", "GET"],
  ["/reservations", "POST"]
]);

function sendJson(response, status, body, headers = {}) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...headers
  });
  response.end(payload);
}

async function readJsonBody(request) {
  const chunks = [];
  let size = 0;
  // Keep draining an oversized body so the client still receives the 413 response.
  for await (const chunk of request) {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) {
      chunks.push(chunk);
    }
  }
  if (size > MAX_BODY_BYTES) {
    return { tooLarge: true };
  }
  try {
    return { value: JSON.parse(Buffer.concat(chunks).toString("utf8")) };
  } catch {
    return { invalid: true };
  }
}

export function createApp({ inventory = createInventory() } = {}) {
  return createServer(async (request, response) => {
    try {
      const { pathname } = new URL(request.url ?? "/", "http://localhost");
      const method = routes.get(pathname);

      if (!method) {
        sendJson(response, 404, { error: "not found" });
        return;
      }
      if (request.method !== method) {
        sendJson(response, 405, { error: "method not allowed" }, { allow: method });
        return;
      }
      if (pathname === "/health") {
        sendJson(response, 200, { status: "ready" });
        return;
      }
      if (pathname === "/products") {
        sendJson(response, 200, { products: inventory.listProducts() });
        return;
      }

      const body = await readJsonBody(request);
      if (body.tooLarge) {
        sendJson(response, 413, { error: "request too large" });
        return;
      }
      if (body.invalid) {
        sendJson(response, 400, { error: "invalid request" });
        return;
      }
      const result = inventory.reserve(body.value);
      sendJson(response, result.status, result.body);
    } catch {
      if (!response.headersSent) {
        sendJson(response, 500, { error: "internal error" });
      } else {
        response.destroy();
      }
    }
  });
}

export function parsePort(value) {
  if (value === undefined || value === "") {
    return DEFAULT_PORT;
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT must be an integer from 0 to 65535, got "${value}".`);
  }
  return port;
}

function startFromCommandLine() {
  const port = parsePort(process.env.PORT);
  const host = DEFAULT_HOST;
  const server = createApp();

  server.on("request", (request, response) => {
    response.on("finish", () => {
      console.log(`${request.method} ${request.url} -> ${response.statusCode}`);
    });
  });
  server.listen(port, host, () => {
    const { port: boundPort } = server.address();
    console.log(`playground-api běží na http://${host}:${boundPort} (syntetická data v paměti, restart = čistý stav)`);
  });

  const shutdown = () => server.close(() => process.exit(0));
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startFromCommandLine();
}
