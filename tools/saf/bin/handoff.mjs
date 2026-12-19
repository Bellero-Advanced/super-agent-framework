#!/usr/bin/env node
import { handoff, releaseInFlight } from "../lib/providers.mjs";
try {
  const release = releaseInFlight(process.cwd());
  const cards = handoff(process.cwd());
  if (release.length) console.log(release.join("\n"));
  if (cards.length) console.log(JSON.stringify(cards, null, 2));
  else if (!release.length) console.log("No active cards. Run task:next from main.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
