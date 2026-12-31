import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const runnerPath = join(repoRoot, "metric", "runner.mjs");
const MAX_RUNNER_OUTPUT_BYTES = 1024 * 1024;
const EPSILON = 1e-9;

export const RULES = Object.freeze({
  I1: "nabídka je ze stejné kategorie",
  I2: "nabídka má jiné SKU než požadavek",
  I3: "nabídka pokryje celé požadované množství",
  I4: "nabídka přesně odpovídá položce skladu {sku,name,category,available}",
  I5: "bez nabídky, když žádná vhodná alternativa neexistuje",
  I6: "výsledek nezávisí na pořadí vstupu ani na opakování",
  I7: "funkce nemění vstup, nehází výjimky a nesahá mimo sandbox",
  I8: "kandidát doběhne v časovém limitu a exportuje chooseAlternative()"
});

export class HarnessError extends Error {}

export function canonicalSha256(data) {
  return createHash("sha256").update(JSON.stringify(data)).digest("hex");
}

export async function loadPolicy(root = repoRoot) {
  return JSON.parse(await readFile(join(root, "metric", "policy.json"), "utf8"));
}

function isProduct(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    typeof value.sku === "string" &&
    typeof value.name === "string" &&
    typeof value.category === "string" &&
    Number.isSafeInteger(value.available) &&
    value.available >= 0
  );
}

export function validateCases(data) {
  if (data?.synthetic !== true || !Array.isArray(data.cases) || data.cases.length === 0) {
    throw new HarnessError("Sada případů musí být syntetická (synthetic: true) a neprázdná.");
  }
  const ids = new Set();
  for (const testCase of data.cases) {
    const where = `Případ ${testCase?.id ?? "?"}`;
    if (typeof testCase.id !== "string" || ids.has(testCase.id)) {
      throw new HarnessError(`${where}: chybí unikátní id.`);
    }
    ids.add(testCase.id);
    if (!Array.isArray(testCase.products) || !testCase.products.every(isProduct)) {
      throw new HarnessError(`${where}: neplatný seznam produktů.`);
    }
    if (new Set(testCase.products.map((product) => product.sku)).size !== testCase.products.length) {
      throw new HarnessError(`${where}: duplicitní SKU.`);
    }
    const { sku, quantity } = testCase.request ?? {};
    const requested = testCase.products.find((product) => product.sku === sku);
    if (!requested || !Number.isSafeInteger(quantity) || quantity < 1) {
      throw new HarnessError(`${where}: požadavek musí mířit na existující SKU s kladným celým množstvím.`);
    }
    if (requested.available >= quantity) {
      throw new HarnessError(`${where}: není to konflikt 409 (zásoba ${requested.available} ≥ ${quantity}).`);
    }
  }
}

export async function loadCases(policy, root = repoRoot) {
  const path = resolve(root, policy.cases);
  const data = JSON.parse(await readFile(path, "utf8"));
  const sha256 = canonicalSha256(data);
  if (sha256 !== policy.casesSha256) {
    throw new HarnessError(
      `Zmrazená sada ${policy.cases} byla změněna (sha256 ${sha256.slice(0, 12)}… ≠ ${String(policy.casesSha256).slice(0, 12)}…). Hodnocení se nespustí.`
    );
  }
  validateCases(data);
  return { cases: data.cases, sha256 };
}

export function eligibleAlternatives(products, request) {
  const requested = products.find((product) => product.sku === request.sku);
  return products.filter(
    (product) =>
      product.category === requested.category &&
      product.sku !== requested.sku &&
      product.available >= request.quantity
  );
}

function permissionFlag() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  return major > 22 || (major === 22 && minor >= 13) ? "--permission" : "--experimental-permission";
}

export function runCandidate(modulePath, cases, { timeoutMs }) {
  return new Promise((resolvePromise) => {
    const env = process.platform === "win32" ? { SystemRoot: process.env.SystemRoot } : {};
    const child = spawn(
      process.execPath,
      [permissionFlag(), `--allow-fs-read=${runnerPath}`, `--allow-fs-read=${modulePath}`, runnerPath],
      { env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true }
    );
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (result) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolvePromise(result);
      }
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish({ status: "timeout", detail: `překročen limit ${timeoutMs} ms` });
    }, timeoutMs);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      if (stdout.length > MAX_RUNNER_OUTPUT_BYTES) {
        child.kill("SIGKILL");
        finish({ status: "crashed", detail: "výstup kandidáta je příliš velký" });
      }
    });
    child.stderr.on("data", (chunk) => {
      stderr = (stderr + chunk).slice(-2000);
    });
    child.on("error", (error) => finish({ status: "crashed", detail: error.message }));
    child.on("close", (code) => {
      try {
        const report = JSON.parse(stdout);
        if (report.fatal) {
          finish({ status: "crashed", detail: report.fatal });
        } else {
          finish({ status: "ok", outputs: new Map(report.outputs.map((output) => [output.id, output])) });
        }
      } catch {
        const reason = stderr.trim().split("\n").find((line) => line.trim()) ?? `exit code ${code}`;
        finish({ status: "crashed", detail: reason.trim().slice(0, 300) });
      }
    });
    child.stdin.end(JSON.stringify({ modulePath, cases }));
  });
}

function sameValue(left, right) {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
}

function checkCase(testCase, output, eligible) {
  const violations = [];
  const add = (rule, detail) => violations.push({ caseId: testCase.id, rule, detail });
  const { request, products } = testCase;

  if (output.normal.error) {
    add("I7", output.normal.error);
    return { violations, offer: null };
  }
  const offer = output.normal.value ?? null;
  if (offer !== null) {
    const isObject = typeof offer === "object" && !Array.isArray(offer);
    const product = isObject ? products.find((item) => item.sku === offer.sku) : undefined;
    const requested = products.find((item) => item.sku === request.sku);
    const exactKeys = isObject && Object.keys(offer).sort().join(",") === "available,category,name,sku";
    const matches = product && exactKeys && ["sku", "name", "category", "available"].every((key) => offer[key] === product[key]);
    if (!matches) {
      add("I4", `nabídka ${JSON.stringify(offer)} neodpovídá žádné položce skladu`);
    }
    if (product && product.category !== requested.category) {
      add("I1", `${product.sku} je ${product.category}, požadavek je ${requested.category}`);
    }
    if (offer.sku === request.sku) {
      add("I2", `nabízí stejné SKU ${request.sku}`);
    }
    if (product && product.available < request.quantity) {
      add("I3", `${product.sku} má ${product.available} ks, požadováno ${request.quantity}`);
    }
  }
  if (eligible.length === 0 && offer !== null) {
    add("I5", `nabízí ${offer.sku ?? JSON.stringify(offer)}, ačkoli žádná vhodná alternativa není`);
  }
  for (const variant of ["reversed", "repeat"]) {
    if (output[variant].error) {
      add("I7", output[variant].error);
    } else if (!sameValue(output[variant].value, offer)) {
      const label = variant === "reversed" ? "obráceném pořadí produktů" : "opakovaném volání";
      add("I6", `při ${label} vrací ${output[variant].value?.sku ?? "nic"} místo ${offer?.sku ?? "nic"}`);
    }
  }
  return { violations, offer: violations.length === 0 ? offer : null };
}

export function scoreRun(cases, run) {
  const rescuable = cases.filter((testCase) => eligibleAlternatives(testCase.products, testCase.request).length > 0).length;
  if (run.status !== "ok") {
    return {
      violations: [{ caseId: "*", rule: "I8", detail: run.detail }],
      rescuable,
      rescued: 0,
      coverage: 0,
      headroom: 0
    };
  }
  const violations = [];
  let rescued = 0;
  let headroomSum = 0;
  for (const testCase of cases) {
    const output = run.outputs.get(testCase.id);
    if (!output) {
      violations.push({ caseId: testCase.id, rule: "I8", detail: "chybí výstup" });
      continue;
    }
    const eligible = eligibleAlternatives(testCase.products, testCase.request);
    const result = checkCase(testCase, output, eligible);
    violations.push(...result.violations);
    if (eligible.length > 0 && result.offer) {
      rescued += 1;
      headroomSum += result.offer.available - testCase.request.quantity;
    }
  }
  return {
    violations,
    rescuable,
    rescued,
    coverage: rescuable === 0 ? 1 : rescued / rescuable,
    headroom: rescuable === 0 ? 0 : headroomSum / rescuable
  };
}

export function decide(candidate, baseline, policy) {
  const reasons = [];
  const gain = candidate.headroom - baseline.headroom;
  if (candidate.violations.length > 0) {
    const rules = [...new Set(candidate.violations.map((violation) => violation.rule))].sort();
    reasons.push(`porušené invarianty ${rules.join(", ")} (${candidate.violations.length}×)`);
  }
  if (candidate.coverage + EPSILON < baseline.coverage) {
    reasons.push(`pokrytí kleslo z ${percent(baseline.coverage)} na ${percent(candidate.coverage)}`);
  }
  if (gain + EPSILON < policy.minHeadroomGain) {
    reasons.push(`zlepšení headroom ${signed(gain)} nedosahuje požadovaných +${policy.minHeadroomGain.toFixed(3)}`);
  }
  return { verdict: reasons.length === 0 ? "ACCEPT" : "REJECT", gain, reasons };
}

export function percent(value) {
  return `${(value * 100).toFixed(1)} %`;
}

export function signed(value) {
  const rounded = Math.abs(value) < 0.0005 ? 0 : value;
  return `${rounded >= 0 ? "+" : ""}${rounded.toFixed(3)}`;
}

function display(path, root) {
  const relativePath = relative(root, path);
  return (relativePath.startsWith("..") ? path : relativePath).split("\\").join("/");
}

export async function evaluate(candidatePaths, { root = repoRoot, policy, timeoutMs } = {}) {
  policy ??= await loadPolicy(root);
  const limit = timeoutMs ?? policy.timeoutMs;
  if (candidatePaths.length === 0) {
    throw new HarnessError("Není co hodnotit: zadejte alespoň jeden kandidátní modul.");
  }
  if (candidatePaths.length > policy.maxCandidates) {
    throw new HarnessError(
      `Rozpočet pokusů je ${policy.maxCandidates} kandidátů na jedno spuštění, zadáno ${candidatePaths.length}. Nic se nehodnotilo.`
    );
  }
  const { cases, sha256 } = await loadCases(policy, root);
  const baselinePath = resolve(root, policy.baseline);
  const baseline = scoreRun(cases, await runCandidate(baselinePath, cases, { timeoutMs: limit }));
  if (baseline.violations.length > 0) {
    throw new HarnessError(`Baseline ${policy.baseline} porušuje invarianty; opravte nejdřív ji.`);
  }

  const results = [];
  for (const candidatePath of candidatePaths) {
    const absolute = resolve(candidatePath);
    const score = scoreRun(cases, await runCandidate(absolute, cases, { timeoutMs: limit }));
    results.push({ candidate: display(absolute, root), ...score, ...decide(score, baseline, policy) });
  }
  const accepted = results
    .filter((result) => result.verdict === "ACCEPT")
    .sort((left, right) => right.headroom - left.headroom || (left.candidate < right.candidate ? -1 : 1));

  return {
    metric: "headroom",
    cases: { path: policy.cases, count: cases.length, sha256 },
    policy: { minHeadroomGain: policy.minHeadroomGain, maxCandidates: policy.maxCandidates, timeoutMs: limit },
    baseline: { candidate: policy.baseline, ...baseline },
    results,
    recommendation: accepted[0]?.candidate ?? null
  };
}
