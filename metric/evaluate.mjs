#!/usr/bin/env node
// Ohraničená smyčka zlepšování metriky: ohodnotí navržená řazení na zmrazené sadě,
// vynutí invarianty a vypíše verdikt. Nic necommituje, nemerguje ani nemění soubory.
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { HarnessError, RULES, evaluate, percent, repoRoot, signed } from "./harness.mjs";

const VERDICT = { ACCEPT: "PŘIJAT", REJECT: "ZAMÍTNUT" };

async function defaultCandidates() {
  const directory = join(repoRoot, "metric", "candidates");
  const files = (await readdir(directory)).filter((file) => file.endsWith(".mjs")).sort();
  return files.map((file) => join(directory, file));
}

function printReport(report) {
  const lines = [];
  lines.push("Metrika headroom = průměr kusů, které u nabídnuté alternativy zůstanou po jejím přijetí");
  lines.push("                   (přes konflikty, kde vhodná alternativa existuje; vyšší je lepší).");
  lines.push(
    `Zmrazená sada: ${report.cases.path} · ${report.cases.count} případů · sha256 ${report.cases.sha256.slice(0, 12)}… ✓ odpovídá metric/policy.json`
  );
  lines.push(
    `Limity: max ${report.policy.maxCandidates} kandidátů na spuštění · ${report.policy.timeoutMs} ms na kandidáta · požadované zlepšení ≥ +${report.policy.minHeadroomGain.toFixed(3)}`
  );
  lines.push(
    `Baseline ${report.baseline.candidate}: pokrytí ${percent(report.baseline.coverage)} · headroom ${report.baseline.headroom.toFixed(3)}`
  );
  lines.push("");
  const width = Math.max(9, ...report.results.map((result) => result.candidate.length));
  lines.push(`${"Kandidát".padEnd(width)}  Pokrytí   Headroom  Δ vs. baseline  Porušení  Verdikt`);
  for (const result of report.results) {
    lines.push(
      [
        result.candidate.padEnd(width),
        percent(result.coverage).padStart(7),
        result.headroom.toFixed(3).padStart(10),
        signed(result.gain).padStart(15),
        String(result.violations.length).padStart(9),
        ` ${VERDICT[result.verdict]}`
      ].join(" ")
    );
  }
  for (const result of report.results.filter((item) => item.verdict === "REJECT")) {
    lines.push("");
    lines.push(`✗ ${result.candidate}: ${result.reasons.join("; ")}`);
    for (const violation of result.violations.slice(0, 4)) {
      lines.push(`    ${violation.caseId} ${violation.rule} (${RULES[violation.rule]}): ${violation.detail}`);
    }
    if (result.violations.length > 4) {
      lines.push(`    … a dalších ${result.violations.length - 4} porušení`);
    }
  }
  lines.push("");
  lines.push(
    report.recommendation
      ? `Doporučení: navrhnout ${report.recommendation} v pull requestu k lidské revizi. Harness nic nemerguje.`
      : "Doporučení: žádný kandidát neprošel; ponechat baseline. Harness nic nemerguje."
  );
  console.log(lines.join("\n"));
}

const args = process.argv.slice(2);
const json = args.includes("--json");
const paths = args.filter((arg) => arg !== "--json");

try {
  const report = await evaluate(paths.length > 0 ? paths : await defaultCandidates());
  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printReport(report);
  }
  process.exitCode = report.recommendation ? 0 : 1;
} catch (error) {
  if (!(error instanceof HarnessError)) {
    throw error;
  }
  console.error(`Hodnocení zastaveno: ${error.message}`);
  process.exitCode = 2;
}
