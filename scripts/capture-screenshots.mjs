#!/usr/bin/env node
// Přegeneruje snímky v docs/img z reálných výstupů příkazů: spustí API na 127.0.0.1:4311,
// provede curl, npm test a metriku, výstup vykreslí jako terminál a vyfotí headless Edge/Chrome.
// Volitelný nástroj pro autory dokumentace; testy ho nespouštějí.
// Použití: node scripts/capture-screenshots.mjs   (BROWSER=/cesta/k/prohlizeci pro vlastní prohlížeč)
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const output = join(root, "docs", "img");
const base = "http://127.0.0.1:4311";
const ready = existsSync(join(root, "src", "alternatives.mjs"));

function findBrowser() {
  const candidates = [
    process.env.BROWSER,
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/microsoft-edge"
  ];
  const found = candidates.find((path) => path && existsSync(path));
  if (!found) {
    throw new Error("Nenalezen Edge ani Chrome; nastavte proměnnou BROWSER.");
  }
  return found;
}

function run(command, args) {
  const npm = command === "npm" && process.platform === "win32";
  const result = spawnSync(npm ? `npm ${args.join(" ")}` : command, npm ? [] : args, {
    cwd: root,
    encoding: "utf8",
    shell: npm,
    env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" }
  });
  return `${result.stdout ?? ""}${result.stderr ?? ""}`.replace(/\r\n/g, "\n").trimEnd();
}

function curl(display, args) {
  return { command: `curl -s ${display}`, output: run("curl", ["-s", "-w", "\\n# HTTP %{http_code}", ...args]) };
}

function post(body) {
  const json = JSON.stringify(body);
  return curl(
    `-X POST ${base}/reservations -H "content-type: application/json" -d '${json}'`,
    ["-X", "POST", `${base}/reservations`, "-H", "content-type: application/json", "-d", json]
  );
}

function get(path) {
  return curl(`${base}${path}`, [`${base}${path}`]);
}

function tail(text, lines) {
  return text.split("\n").slice(-lines).join("\n");
}

async function startApi() {
  const child = spawn(process.execPath, ["src/server.mjs"], { cwd: root, env: { ...process.env, PORT: "4311" } });
  let log = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => (log += chunk));
  await new Promise((resolve, reject) => {
    child.stdout.on("data", (chunk) => {
      log += chunk;
      if (log.includes("běží na")) resolve();
    });
    child.on("exit", () => reject(new Error(`API se nespustilo (port 4311 obsazen?):\n${log}`)));
  });
  return { child, log: () => log.trimEnd() };
}

function escape(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function render(title, steps) {
  const body = steps
    .map(({ command, output: text }) => {
      const prompt = command ? `<div class="cmd"><span class="ps">$</span> ${escape(command)}</div>` : "";
      return `${prompt}<pre>${escape(text)}</pre>`;
    })
    .join("");
  const lines = steps.reduce((sum, { command, output: text }) => {
    const wrapped = text.split("\n").reduce((count, line) => count + Math.max(1, Math.ceil(line.length / 132)), 0);
    return sum + wrapped + (command ? Math.ceil(command.length / 128) + 1 : 1);
  }, 0);
  const html = `<!doctype html><html lang="cs"><meta charset="utf-8"><style>
    body{margin:0;background:#0d1117;font:15px/1.45 "Cascadia Mono",Consolas,"DejaVu Sans Mono",monospace;color:#e6edf3}
    .bar{background:#161b22;border-bottom:1px solid #30363d;padding:10px 18px;color:#8b949e;font-family:"Segoe UI",system-ui,sans-serif;font-size:14px}
    .bar b{color:#e6edf3;font-weight:600}.dots{display:inline-block;margin-right:12px;letter-spacing:4px;color:#484f58}
    main{padding:14px 22px}.cmd{color:#7ee787;white-space:pre-wrap;word-break:break-all;margin-top:10px}.ps{color:#58a6ff}
    pre{margin:2px 0 6px;white-space:pre-wrap;word-break:break-word;font:inherit;color:#e6edf3}
  </style><div class="bar"><span class="dots">●●●</span><b>${escape(title)}</b> · playground-api</div><main>${body}</main></html>`;
  return { html, height: Math.min(2400, 90 + lines * 22) };
}

async function screenshot(browser, workdir, name, title, steps) {
  const { html, height } = render(title, steps);
  const htmlPath = join(workdir, `${name}.html`);
  await writeFile(htmlPath, html);
  const target = join(output, `${name}.png`);
  const result = spawnSync(browser, [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--force-device-scale-factor=1",
    `--user-data-dir=${join(workdir, "profile")}`,
    `--window-size=1280,${height}`,
    `--screenshot=${target}`,
    pathToFileURL(htmlPath).href
  ], { encoding: "utf8", timeout: 60_000 });
  if (!existsSync(target)) {
    throw new Error(`Snímek ${name} se nevytvořil: ${result.stderr}`);
  }
  console.log(`✓ docs/img/${name}.png`);
}

const browser = findBrowser();
await mkdir(output, { recursive: true });
const workdir = await mkdtemp(join(tmpdir(), "playground-shots-"));
const scenes = [];

const api = await startApi();
try {
  if (!ready) {
    const health = get("/health");
    const products = get("/products");
    scenes.push(["01-start-health-products", "npm start → GET /health a /products", [
      { command: "npm start", output: api.log() },
      health,
      products
    ]]);
    scenes.push(["02-start-409-bez-alternativy", "demo-start: 409 bez dalšího kroku", [
      post({ sku: "SKU-001", quantity: 1 }),
      post({ sku: "SKU-002", quantity: 2 }),
      get("/products")
    ]]);
  } else {
    scenes.push(["05-ready-409-s-alternativou", "demo-ready: 409 s alternativou (čerstvý start)", [
      post({ sku: "SKU-001", quantity: 1 }),
      post({ sku: "SKU-003", quantity: 2 }),
      post({ sku: "SKU-005", quantity: 1 }),
      post({ sku: "SKU-001", quantity: 5 }),
      get("/products")
    ]]);
  }
} finally {
  api.child.kill();
}

scenes.push([ready ? "07-ready-testy" : "03-testy", "npm test", [
  { command: "npm test", output: tail(run("npm", ["test"]), 14) }
]]);
if (!ready) {
  scenes.push(["04-metrika", "npm run metric", [{ command: "npm run metric", output: run(process.execPath, ["metric/evaluate.mjs"]) }]]);
} else {
  scenes.push(["06-metrika-produkce", "Produkční implementace na zmrazené sadě", [
    { command: "node metric/evaluate.mjs src/alternatives.mjs", output: run(process.execPath, ["metric/evaluate.mjs", "src/alternatives.mjs"]) }
  ]]);
}

try {
  for (const [name, title, steps] of scenes) {
    await screenshot(browser, workdir, name, title, steps);
  }
} finally {
  await rm(workdir, { recursive: true, force: true, maxRetries: 3 });
}
