import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const workflows = fileURLToPath(new URL("../.github/workflows/", import.meta.url));
const agentic = ["goal-review", "issue-triage"];
const unattendedTriggers = /^\s{2}(schedule|issues|issue_comment|pull_request|pull_request_target|pull_request_review|push|workflow_run|discussion|release|label|fork|watch):/m;

function read(name) {
  return readFileSync(join(workflows, name), "utf8").replace(/\r\n/g, "\n");
}

function frontmatter(source) {
  const match = source.match(/^---\n([\s\S]*?)\n---\n/);
  assert.ok(match, "missing frontmatter");
  return match[1];
}

function topLevelBlock(yaml, key) {
  const match = yaml.match(new RegExp(`^${key}:\\n((?:[ #].*\\n|\\n)*)`, "m"));
  assert.ok(match, `missing ${key}: block`);
  return match[1];
}

function number(yaml, key) {
  const match = yaml.match(new RegExp(`^${key}: (\\d+)$`, "m"));
  assert.ok(match, `missing ${key}`);
  return Number(match[1]);
}

test("the repository ships exactly the two agentic workflows with compiled locks", () => {
  const sources = readdirSync(workflows).filter((file) => file.endsWith(".md")).sort();
  assert.deepEqual(sources, agentic.map((name) => `${name}.md`));
  for (const name of agentic) {
    assert.ok(existsSync(join(workflows, `${name}.lock.yml`)), `${name}.lock.yml is missing; run npm run workflows:compile`);
  }
});

for (const name of agentic) {
  test(`${name} runs only on manual dispatch with a tight budget and read-only permissions`, () => {
    const yaml = frontmatter(read(`${name}.md`));
    const on = topLevelBlock(yaml, "on");
    assert.match(on, /^\s{2}workflow_dispatch:/m);
    assert.doesNotMatch(on, unattendedTriggers);

    assert.ok(number(yaml, "max-ai-credits") <= 30);
    assert.ok(number(yaml, "max-daily-ai-credits") <= 90);
    assert.ok(number(yaml, "max-turns") <= 30);
    assert.ok(number(yaml, "timeout-minutes") <= 10);

    const permissions = topLevelBlock(yaml, "permissions");
    assert.doesNotMatch(permissions, /:\s*write\b/);

    const safeOutputs = topLevelBlock(yaml, "safe-outputs");
    assert.doesNotMatch(safeOutputs, /merge-pull-request|create-pull-request|push-to-pull-request-branch|assign-to-agent|close-issue/);
    for (const match of safeOutputs.matchAll(/^\s{4}max: (\d+)$/gm)) {
      assert.equal(Number(match[1]), 1);
    }
    assert.doesNotMatch(safeOutputs, /target: "\*"/);
  });

  test(`${name}.lock.yml keeps the manual-only trigger`, () => {
    const lock = read(`${name}.lock.yml`);
    const on = topLevelBlock(lock, "on");
    assert.match(on, /^\s{2}workflow_dispatch:/m);
    assert.doesNotMatch(on, unattendedTriggers);
    assert.match(lock, /^# gh-aw-metadata: .*"strict":true/m);
  });
}
