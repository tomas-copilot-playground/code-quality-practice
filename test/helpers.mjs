import { createApp } from "../src/server.mjs";

export async function withServer(run, options) {
  const server = createApp(options);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address();
    return await run(`http://127.0.0.1:${port}`);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
}

export async function postReservation(baseUrl, body) {
  const response = await fetch(`${baseUrl}/reservations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body)
  });
  return { status: response.status, body: await response.json() };
}

export async function getProducts(baseUrl) {
  const response = await fetch(`${baseUrl}/products`);
  return (await response.json()).products;
}
