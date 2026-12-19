import assert from "node:assert/strict";
import { join } from "node:path";
import { after, test } from "node:test";
import { cleanup } from "../helpers.mjs";
import { EX, REPO, exampleCopy, harness, put, read, readJson, rendered, script, sha1 } from "./refresh-fakes.mjs";
import { globToRegExp, toGlob } from "../../kit/tools-saf/lib/glob.mjs";

after(cleanup);

const README = "docs/plan/README.md";
const RULE = ".claude/rules/tests.md";
const CARD = "docs/plan/tasks/_template.md";

test("COPIES-AC-18 the re-render writes unedited plan docs and rules older than the rendering, keeps an edited card template, and a second run does nothing", async () => {
  const { root } = await exampleCopy();
  const manifestPath = `${EX}/.saf/manifest.json`;
  const manifest = readJson(root, manifestPath);
  const want = new Map(rendered(root).actions.map((a) => [a.path, a.content]));
  for (const rel of [README, RULE]) {
    put(root, `${EX}/${rel}`, `older ${rel}\n`);
    manifest.files[rel] = sha1(`older ${rel}\n`);
  }
  put(root, `${EX}/${CARD}`, "edited by the team\n");
  put(root, manifestPath, manifest);
  const h = harness(root);
  assert.equal(await h.run(), 0, h.lines.join("\n"));
  for (const rel of [README, RULE]) {
    assert.equal(read(root, `${EX}/${rel}`), want.get(rel));
    assert.equal(readJson(root, manifestPath).files[rel], sha1(want.get(rel)));
  }
  assert.equal(read(root, `${EX}/${CARD}`), "edited by the team\n");
  assert.ok(h.lines.includes(`kept (edited): ${CARD}`), h.lines.join("\n"));
  assert.ok(h.lines.includes("example re-rendered: 4"), h.lines.join("\n")); // the two files above, plus CLAUDE.md and the implementer agent that exampleCopy makes older
  const again = harness(root);
  assert.equal(await again.run(), 0);
  assert.ok(again.lines.includes("example re-rendered: 0"), again.lines.join("\n"));
});

test("COPIES-AC-19 the example's plan docs and every rule file are planned `same` by the setup", () => {
  const actions = rendered(REPO).actions;
  const paths = ["docs/plan/README.md", "docs/plan/tasks/_template.md", "docs/plan/briefs/_template.md", ...actions.filter((a) => a.path.startsWith(".claude/rules/")).map((a) => a.path)];
  assert.ok(paths.length >= 7, "the example plans the three plan docs and its rules");
  assert.deepEqual(paths.map((p) => [p, actions.find((a) => a.path === p)?.action]).filter(([, a]) => a !== "same"), []);
});

test("COPIES-AC-21 every example path the re-render accepts lies under an owned glob, and each owned glob is in workflow.alwaysAllowed", () => {
  const T = script.TABLE;
  const globs = T.ownedGlobs.map((g) => globToRegExp(toGlob(g)));
  const accepted = rendered(REPO).actions.map((a) => a.path).filter((p) => T.rerender.only(p));
  assert.ok(accepted.length > 10, "the table accepts the agents, rules and plan docs");
  for (const rel of [...accepted, ...T.planDocs]) assert.ok(globs.some((re) => re.test(`${EX}/${rel}`)), `${rel} is under an owned glob`);
  const allowed = readJson(REPO, "saf.config.json").workflow.alwaysAllowed;
  for (const g of T.ownedGlobs) assert.ok(allowed.includes(g), `${g} is in alwaysAllowed`);
  assert.ok(join(REPO, EX));
});
