#!/usr/bin/env node
import { findRoot, loadConfig } from "../lib/config.mjs";
import { analyzeFactory, factoryLines, factoryText } from "../lib/factory.mjs";
import { EVIDENCE_DIR, diskIo, loadPlan, MILESTONE_ID } from "../lib/plan.mjs";

const args = process.argv.slice(2);
const [mid, option] = args;
const badArgs = !MILESTONE_ID.test(mid ?? "") || args.length > 2 || (option !== undefined && option !== "--json");

let lang = "en";
try {
  const root = findRoot();
  const config = loadConfig(root);
  lang = config.people.docLanguage;
  if (badArgs) throw new Error(factoryText(lang).usage);

  const io = diskIo(root);
  const report = analyzeFactory(loadPlan(root, config, {
    ...io,
    read(path) {
      try {
        return io.read(path);
      } catch (error) {
        // Feed unreadable review files to the same parser as malformed histories.
        if (path.startsWith(`${EVIDENCE_DIR}/reviews/`)) return "";
        throw error;
      }
    },
  }), mid);
  if (!report) throw new Error(`${factoryText(lang).unknown}: ${mid}`);
  console.log(option === "--json" ? JSON.stringify(report, null, 2) : factoryLines(report, lang).join("\n"));
} catch (error) {
  console.error(badArgs ? factoryText(lang).usage : error.message);
  process.exitCode = 1;
}
