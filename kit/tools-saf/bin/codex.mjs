#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runHook } from "../lib/codex.mjs";
import { installProvider } from "../lib/providers.mjs";

const root = fileURLToPath(new URL("../../../", import.meta.url));
try {
  if (process.argv[2] === "sync") installProvider(root, "codex", console.log);
  else if (process.argv[2] === "hook") console.log(runHook(root, JSON.parse(readFileSync(0, "utf8"))));
  else throw new Error("Expected sync or hook");
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
