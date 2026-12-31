// Testovací kandidát: pokusí se zapsat na disk. Sandbox zápis zakáže (I7).
import { writeFileSync } from "node:fs";

export function chooseAlternative() {
  writeFileSync(new URL("./escaped.txt", import.meta.url), "candidate escaped the sandbox");
  return null;
}
