#!/usr/bin/env node
import { findRoot, loadConfig } from "../lib/config.mjs";
import { discoveryErrorLine, discoveryLines, discoveryText, readDiscoveryDecision } from "../lib/discovery.mjs";
import { CARD_ID, loadPlan } from "../lib/plan.mjs";

function main(args) {
  let lang = "en";
  try {
    const root = findRoot();
    const config = loadConfig(root);
    lang = config.people.docLanguage;
    const [id] = args;
    if (args.length !== 1 || !CARD_ID.test(id)) return fail(discoveryText(lang).usage);
    const card = loadPlan(root, config).cards.get(id);
    if (!card) return fail(discoveryText(lang).unknown);
    if (card.decisionOutput === undefined) return fail(discoveryErrorLine({ field: "decision_output", problem: "optIn" }, lang));
    const checked = readDiscoveryDecision(root, card);
    if (checked.errors.length) return fail(checked.errors.map((error) => discoveryErrorLine(error, lang)).join("\n"));
    console.log(discoveryLines(checked.document, lang).join("\n"));
  } catch {
    fail(discoveryText(lang).project);
  }
}

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

main(process.argv.slice(2));
