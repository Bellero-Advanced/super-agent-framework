#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { installProvider, provider } from "../kit/tools-saf/lib/providers.mjs";
import { init, kitVersion, upgrade } from "../src/install.mjs";

const HELP = `SAF — Super Agent Framework

usage:
  saf init [--provider claude|codex|both] [--dir <path>] [--answers <file.json>] [--adopt | --no-adopt]
  saf upgrade [--provider claude|codex|both] [--dir <path>]
  saf version

  (npx create-saf [dir] and npm create saf run "saf init")

init      copy the SAF engine (tools/saf/) and the /saf-setup skill into the project, then
          open \`claude\` and type /saf-setup — or pass --answers to set up without the interview
upgrade   replace the vendored engine and the setup skill, refresh the /saf commands and skills
          SAF ships (unless edited); project docs and the plan are not touched
`;

const argv = process.argv.slice(2).filter((a) => a !== "--");
const flag = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const log = (s) => process.stdout.write(`${s}\n`);

async function main() {
  const cmd = argv[0];
  const root = resolve(flag("--dir") ?? process.cwd());
  const target = provider(argv.includes("--provider") ? flag("--provider") ?? "" : undefined);
  switch (cmd) {
    case "init": {
      const file = flag("--answers");
      const answers = file ? JSON.parse(readFileSync(resolve(file), "utf8")) : undefined;
      const adopt = argv.includes("--adopt") ? true : argv.includes("--no-adopt") ? false : undefined;
      await init(root, { answers, adopt, log: (line) => {
        if (target !== "codex" || !/^(Next: open Claude|    claude|    \/saf-setup)/.test(line)) log(line);
      } });
      installProvider(root, target, log);
      return 0;
    }
    case "upgrade": {
      const r = await upgrade(root, { log });
      if (!r.errors.length) installProvider(root, target, log);
      return r.errors.length ? 1 : 0;
    }
    case "version":
    case "--version":
    case "-v":
      log(kitVersion());
      return 0;
    case undefined:
    case "help":
    case "--help":
    case "-h":
      log(HELP);
      return cmd === undefined ? 2 : 0;
    default:
      process.stderr.write(`unknown command: ${cmd}\n\n${HELP}`);
      return 2;
  }
}

main().then(
  (code) => process.exit(code),
  (e) => {
    process.stderr.write(`✗ ${e instanceof Error ? e.message : e}\n`);
    process.exit(1);
  },
);
