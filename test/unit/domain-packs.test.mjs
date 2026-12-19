import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { ENGINE_SCRIPTS } from "../../kit/tools-saf/lib/config.mjs";
import { PACKS_DIR, PACKS_SHIPPED, folderFiles, packHash, readPack } from "../../kit/tools-saf/lib/packs.mjs";

const domainNames = [
  "mobile-release", "hardware", "owner-switches", "ops-runbooks",
  "submodule-deploy", "db-migration", "security-scanners",
];

function shippedFolders() {
  return readdirSync(PACKS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory()).map((entry) => entry.name);
}

function checkedPack(name, options) {
  const pack = readPack(join(PACKS_DIR, name), options);
  assert.ok(pack.ok, `${name}: ${pack.problems.join("; ")}`);
  return pack;
}

test("DOM-AC-01 shipped packs are valid, hashable and use distinct skill names", () => {
  const folders = shippedFolders();
  for (const name of domainNames) assert.ok(folders.includes(name), `missing pack folder: ${name}`);
  assert.deepEqual([...PACKS_SHIPPED].sort(), folders.sort());

  const takenSkills = [];
  for (const name of folders) {
    const pack = checkedPack(name, { takenSkills });
    assert.equal(pack.name, name);
    assert.match(pack.hash, /^[a-f0-9]{64}$/);
    assert.equal(packHash(join(PACKS_DIR, name), pack.files), pack.hash);
    takenSkills.push(...pack.skills.map((skill) => skill.name));
  }
});

function unrecognizedScripts(source) {
  // Tag a project-owned script immediately after that invocation, for example
  // `npm run app-build` (project's own command).
  const invocations = [...source.matchAll(/\bnpm[ \t]+run[ \t]+([\w:-]+(?:\.[\w:-]+)*)/g)];
  return invocations
    .filter(({ 0: invocation, 1: script, index }) => {
      const suffix = source.slice(index + invocation.length);
      const projectOwned = /^`?[ \t]+\(project['’]s own (?:command|script)\)/i.test(suffix);
      return !Object.hasOwn(ENGINE_SCRIPTS, script) && !projectOwned;
    })
    .map(([, script]) => script);
}

test("DOM-AC-02 pack skills refer to SAF mechanisms and name only known SAF scripts or project scripts", () => {
  const scripts = Object.keys(ENGINE_SCRIPTS);
  for (const name of new Set([...domainNames, ...shippedFolders()])) {
    const pack = checkedPack(name);
    for (const skill of pack.skills) {
      const path = `skills/${skill.name}/SKILL.md`;
      const source = pack.texts[path];
      assert.ok(
        /\bcard ID\b|`(?:touch|dont_touch|orders|live: true|workflow\.images)`/i.test(source) ||
          scripts.some((script) => source.includes("`" + script + "`") || source.includes("`" + script + " ")),
        `${name}/${path} should identify a SAF mechanism`,
      );
      for (const file of skill.files) {
        assert.deepEqual(unrecognizedScripts(pack.texts[file]), [], `${name}/${file} names unknown scripts`);
      }
    }
  }
});

test("DOM-AC-02 each npm invocation on the same line is checked", () => {
  assert.deepEqual(unrecognizedScripts("Run `npm run task:verify` and `npm run unknown`."), ["unknown"]);
});

test("DOM-AC-02 the project script marker applies to its own invocation", () => {
  assert.deepEqual(
    unrecognizedScripts("Run `npm run unknown-first`, `npm run app-build` (project's own command), and `npm run unknown-last`."),
    ["unknown-first", "unknown-last"],
  );
});

test("DOM-AC-03 shipped pack folders contain only installable Markdown and the manifest", () => {
  for (const name of new Set([...shippedFolders(), ...domainNames])) {
    const dir = join(PACKS_DIR, name);
    const { files, problems } = folderFiles(dir);
    assert.deepEqual(problems, [], name);
    const pack = checkedPack(name);
    assert.deepEqual([...files.keys()].sort(), ["saf-pack.json", ...pack.files.map(({ path }) => path)].sort(), name);
    assert.ok([...files.keys()].every((path) => path === "saf-pack.json" || path.endsWith(".md")), name);
  }
});

function skillText(name) {
  return Object.values(checkedPack(name).texts).join("\n");
}

test("DOM-AC-04 migration runbook preserves the order of the safety steps", () => {
  const text = skillText("db-migration").toLowerCase();
  const steps = [
    /target guard/, /self-check/, /red then green/, /rehearsal.*rolled-back transaction/,
    /rollback script.*exact live state/, /post-check/, /apply/,
  ];
  let remaining = text;
  for (const step of steps) {
    const match = step.exec(remaining);
    assert.ok(match, `missing or out of order: ${step}`);
    remaining = remaining.slice(match.index + match[0].length);
  }
});

test("DOM-AC-04 the project's scanner policy pins versions and sha256", () => {
  const text = skillText("security-scanners");
  assert.match(text, /\bversion\b/i);
  assert.match(text, /\bsha256\b/i);
  assert.match(text, /project['’]s own tooling/i);
  assert.match(text, /project team owns scanner execution/i);
});

test("DOM-AC-05 docs list each shipped pack on one line with its preview command and audience", () => {
  const doc = readFileSync(new URL("../../docs/packs.md", import.meta.url), "utf8");
  const lines = doc.split(/\r?\n/);
  for (const name of new Set([...PACKS_SHIPPED, ...domainNames])) {
    const command = `\`node tools/saf/bin/saf.mjs pack add ${name}\``;
    const rows = lines.filter((line) => line.includes(command));
    assert.equal(rows.length, 1, name);
    assert.ok(rows[0].startsWith(`- ${command} — `), `${name} should have a single list entry`);
    assert.match(rows[0].slice(`- ${command} — `.length), /\bteams\b/i, `${name} needs an audience`);
  }
});
