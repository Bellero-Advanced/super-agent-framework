#!/usr/bin/env node
import { lstatSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CORE_SKILLS, SKILL_PACKS } from "../kit/tools-saf/lib/config.mjs";
import { installProvider, provider, providerChoices, PROVIDERS } from "../kit/tools-saf/lib/providers.mjs";
import { init, kitVersion, SKILL_DEST, upgrade } from "../src/install.mjs";

const HELP = `SAF — Super Agent Framework

usage:
  saf init [--provider ${providerChoices}] [--dir <path>] [--answers <file.json>] [--adopt | --no-adopt]
  saf upgrade [--provider ${providerChoices}] [--dir <path>]
  saf version

  (npx create-saf [dir] and npm create saf run "saf init")

init      copy the SAF engine (tools/saf/) and setup skill, then follow the selected
          client's setup instructions or pass --answers to skip the interview
upgrade   replace the vendored engine and the setup skill, refresh the /saf commands and skills
          SAF ships (unless edited); project docs and the plan are not touched

provider  claude (default) uses the shared SAF files. codex and both add Codex.
          gemini adds GEMINI.md and shared SAF skill references. all adds both integrations.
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
  const clients = PROVIDERS[target];
  if (clients.gemini && ["init", "upgrade"].includes(cmd)) {
    // The shared installer writes the shipped tools and skill files before Gemini sync.
    const skills = cmd === "upgrade" || flag("--answers")
      ? [SKILL_DEST, ...[...CORE_SKILLS, ...SKILL_PACKS].map((name) => `.claude/skills/${name}`)]
      : [SKILL_DEST];
    for (const dir of ["tools", ".claude", ".claude/skills", ...skills]) {
      const path = resolve(root, dir);
      const info = lstatSync(path, { throwIfNoEntry: false });
      if (info && !info.isDirectory()) throw new Error(`Unsafe directory: ${path}`);
    }
    for (const dir of skills) {
      const path = resolve(root, dir, "SKILL.md");
      const info = lstatSync(path, { throwIfNoEntry: false });
      if (info && !info.isFile()) throw new Error(`Unsafe file: ${path}`);
    }
  }
  switch (cmd) {
    case "init": {
      const file = flag("--answers");
      const answers = file ? JSON.parse(readFileSync(resolve(file), "utf8")) : undefined;
      const adopt = argv.includes("--adopt") ? true : argv.includes("--no-adopt") ? false : undefined;
      await init(root, { answers, adopt, log: (line) => {
        if (clients.claude || !/^(Next: open Claude|    claude|    \/saf-setup)/.test(line)) log(line);
      } });
      installProvider(root, target, log);
      return 0;
    }
    case "upgrade": {
      const r = await upgrade(root, { log: (line) => {
        if (target !== "gemini" || !line.startsWith("Project docs were not changed.")) log(line);
      } });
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
