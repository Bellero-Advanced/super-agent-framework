#!/usr/bin/env node
import { fileURLToPath } from "node:url";
import { installGemini } from "../lib/gemini.mjs";

try {
  if (process.argv[2] !== "sync") throw new Error("Expected sync");
  installGemini(fileURLToPath(new URL("../../../", import.meta.url)), console.log);
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
