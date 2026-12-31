// Runs one candidate in a child process started with the Node.js permission model:
// it may read only this file and the candidate module, and cannot write files,
// spawn processes or start workers. The harness kills it after the time limit.
import { pathToFileURL } from "node:url";

function deepFreeze(value) {
  if (value && typeof value === "object") {
    for (const nested of Object.values(value)) {
      deepFreeze(nested);
    }
    Object.freeze(value);
  }
  return value;
}

function describe(error) {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

async function readStdin() {
  let text = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) {
    text += chunk;
  }
  return JSON.parse(text);
}

const { modulePath, cases } = await readStdin();
let chooseAlternative;
try {
  ({ chooseAlternative } = await import(pathToFileURL(modulePath).href));
} catch (error) {
  process.stdout.write(JSON.stringify({ fatal: `modul nelze načíst: ${describe(error)}` }));
  process.exit(0);
}
if (typeof chooseAlternative !== "function") {
  process.stdout.write(JSON.stringify({ fatal: "modul neexportuje funkci chooseAlternative(products, request)" }));
  process.exit(0);
}

function call(products, request) {
  try {
    const value = chooseAlternative(deepFreeze(structuredClone(products)), deepFreeze(structuredClone(request)));
    return { value: value === undefined ? null : JSON.parse(JSON.stringify(value)) };
  } catch (error) {
    return { error: describe(error) };
  }
}

const outputs = cases.map(({ id, products, request }) => ({
  id,
  normal: call(products, request),
  reversed: call([...products].reverse(), request),
  repeat: call(products, request)
}));
process.stdout.write(JSON.stringify({ outputs }));
