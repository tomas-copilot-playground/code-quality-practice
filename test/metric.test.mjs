import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  HarnessError,
  canonicalSha256,
  evaluate,
  loadCases,
  loadPolicy,
  repoRoot,
  validateCases
} from "../metric/harness.mjs";

const candidate = (name) => join(repoRoot, "metric", "candidates", name);
const fixture = (name) => fileURLToPath(new URL(`./fixtures/metric/${name}`, import.meta.url));

async function evaluateOne(path, options) {
  const report = await evaluate([path], options);
  return { report, result: report.results[0] };
}

test("the frozen case set matches the hash pinned in the policy", async () => {
  const policy = await loadPolicy();
  const data = JSON.parse(await readFile(join(repoRoot, policy.cases), "utf8"));
  assert.equal(canonicalSha256(data), policy.casesSha256);
  const { cases } = await loadCases(policy);
  assert.equal(cases.length, 13);
});

test("a tampered case set stops the evaluation before any candidate runs", async () => {
  const policy = await loadPolicy();
  const data = JSON.parse(await readFile(join(repoRoot, policy.cases), "utf8"));
  data.cases[5].products[3].available = 1;
  const root = await mkdtemp(join(tmpdir(), "playground-metric-"));
  try {
    await mkdir(join(root, "metric"));
    await writeFile(join(root, policy.cases), JSON.stringify(data, null, 2));
    await assert.rejects(loadCases(policy, root), (error) => error instanceof HarnessError && /byla změněna/.test(error.message));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("every frozen case is a synthetic 409 conflict", () => {
  assert.throws(
    () =>
      validateCases({
        synthetic: true,
        cases: [
          {
            id: "X",
            request: { sku: "A", quantity: 1 },
            products: [{ sku: "A", name: "A", category: "audio", available: 1 }]
          }
        ]
      }),
    /není to konflikt 409/
  );
  assert.throws(() => validateCases({ synthetic: false, cases: [] }), /syntetická/);
});

test("the most-stock candidate improves headroom and is accepted", async () => {
  const { report, result } = await evaluateOne(candidate("a-nejvic-skladem.mjs"));
  assert.equal(report.baseline.headroom, 2);
  assert.equal(report.baseline.coverage, 1);
  assert.equal(result.verdict, "ACCEPT");
  assert.deepEqual(result.violations, []);
  assert.equal(result.coverage, 1);
  assert.equal(result.headroom.toFixed(3), "3.444");
  assert.equal(report.recommendation, "metric/candidates/a-nejvic-skladem.mjs");
});

test("a candidate without a tie-break is rejected as order dependent", async () => {
  const { report, result } = await evaluateOne(candidate("b-bez-tie-breaku.mjs"));
  assert.equal(result.verdict, "REJECT");
  assert.deepEqual(
    result.violations.map(({ caseId, rule }) => [caseId, rule]),
    [["C06", "I6"]]
  );
  assert.equal(report.recommendation, null);
});

test("a cross-category candidate is rejected even though it offers more stock", async () => {
  const { result } = await evaluateOne(candidate("c-jina-kategorie.mjs"));
  assert.equal(result.verdict, "REJECT");
  const rules = new Set(result.violations.map((violation) => violation.rule));
  assert.deepEqual([...rules].sort(), ["I1", "I5"]);
  assert.ok(result.violations.some((violation) => violation.caseId === "C11" && violation.rule === "I1"));
});

test("a valid candidate that lowers headroom is rejected", async () => {
  const { result } = await evaluateOne(candidate("d-nejmene-skladem.mjs"));
  assert.equal(result.verdict, "REJECT");
  assert.deepEqual(result.violations, []);
  assert.equal(result.headroom.toFixed(3), "1.444");
  assert.match(result.reasons.join(" "), /nedosahuje/);
});

test("the harness kills a candidate that exceeds its time limit", async () => {
  const { result } = await evaluateOne(fixture("infinite-loop.mjs"), { timeoutMs: 1500 });
  assert.equal(result.verdict, "REJECT");
  assert.deepEqual(result.violations.map((violation) => violation.rule), ["I8"]);
  assert.match(result.violations[0].detail, /1500 ms/);
});

test("a candidate cannot mutate its frozen input", async () => {
  const { result } = await evaluateOne(fixture("mutates-input.mjs"));
  assert.equal(result.verdict, "REJECT");
  assert.ok(result.violations.every((violation) => violation.rule === "I7"));
  assert.match(result.violations[0].detail, /TypeError/);
});

test("a candidate cannot write files from the sandbox", async () => {
  const { result } = await evaluateOne(fixture("writes-file.mjs"));
  assert.equal(result.verdict, "REJECT");
  assert.ok(result.violations.every((violation) => violation.rule === "I7"));
  assert.match(result.violations[0].detail, /allow-fs-write|ERR_ACCESS_DENIED|restricted/i);
  assert.equal(existsSync(fixture("escaped.txt")), false);
});

test("a module without chooseAlternative is rejected", async () => {
  const { result } = await evaluateOne(fixture("missing-export.mjs"));
  assert.equal(result.verdict, "REJECT");
  assert.match(result.violations[0].detail, /neexportuje/);
});

test("the attempt budget is enforced before anything runs", async () => {
  const policy = await loadPolicy();
  const tooMany = Array.from({ length: policy.maxCandidates + 1 }, () => candidate("a-nejvic-skladem.mjs"));
  await assert.rejects(evaluate(tooMany), (error) => error instanceof HarnessError && /Rozpočet pokusů/.test(error.message));
});

test("the CLI reports verdicts through exit codes and changes no files", () => {
  const cli = join(repoRoot, "metric", "evaluate.mjs");
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd: repoRoot, encoding: "utf8" });
  const status = spawnSync("git", ["status", "--porcelain"], { cwd: repoRoot, encoding: "utf8" }).stdout;

  const accepted = run(candidate("a-nejvic-skladem.mjs"));
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.match(accepted.stdout, /PŘIJAT/);
  assert.match(accepted.stdout, /Harness nic nemerguje/);

  const rejected = run(candidate("c-jina-kategorie.mjs"));
  assert.equal(rejected.status, 1, rejected.stderr);
  assert.match(rejected.stdout, /ZAMÍTNUT/);

  const json = run("--json", candidate("d-nejmene-skladem.mjs"));
  assert.equal(json.status, 1);
  assert.equal(JSON.parse(json.stdout).results[0].verdict, "REJECT");

  const overBudget = run(...Array.from({ length: 6 }, () => candidate("a-nejvic-skladem.mjs")));
  assert.equal(overBudget.status, 2);
  assert.match(overBudget.stderr, /Rozpočet pokusů/);

  assert.equal(spawnSync("git", ["status", "--porcelain"], { cwd: repoRoot, encoding: "utf8" }).stdout, status);
});
