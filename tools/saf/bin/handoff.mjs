#!/usr/bin/env node
import { handoff } from "../lib/providers.mjs";
try {
  const cards = handoff(process.cwd());
  console.log(cards.length ? JSON.stringify(cards, null, 2) : "No active cards. Run task:next from main.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
