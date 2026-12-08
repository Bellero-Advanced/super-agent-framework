import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, fakeCtx, lib, planRepo, write } from "../helpers.mjs";

const orders = await lib("orders.mjs");
const task = await lib("task.mjs");
const { loadPlan, sessionContext } = await lib("plan.mjs");
after(cleanup);

const BIN = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const FILE = orders.ORDERS_FILE;
const cli = (root, ...args) => spawnSync(process.execPath, [BIN, ...args], { cwd: root, encoding: "utf8" });
const text = (root) => readFileSync(join(root, FILE), "utf8");
const HEAD = `# Standing orders\n\nfree text\n\n${orders.ORDERS_MARKER}\n`;
const order = (n, kind = "allow") => `- O-${String(n).padStart(3, "0")} · 2026-01-01 · ${kind} · action ${n} · except: none · said: ok ${n}\n`;
const repo = (files = {}, cards = [{ id: "T-M1-01" }]) => planRepo({ cards, files });

/** A card file with `live` and `orders` lines added to the frontmatter. */
const liveCard = (id, lines) => {
  const m = id.split("-")[1];
  return `---\nid: ${id}\nmilestone: ${m}\ntitle: card ${id}\nsize: M\nrole: implementer\n${lines}touch:\n  - src/**\ndont_touch: []\nscenarios: []\n---\n\n# ${id}\n\n## Done when\n\n- \`true\`\n`;
};
const issuesOf = (root, config, id) => loadPlan(root, config).issues.filter((i) => i.includes(`${id}.md`));

test("ORDER-AC-01 add creates the file with header and marker, orders and the revocation keep the rule-2 format, the listing shows the active order", async () => {
  const { root } = await repo();
  assert.equal(existsSync(join(root, FILE)), false);
  const a = cli(root, "task", "order", "add", "--allow", "--action", "deploy staging", "--except", "Fridays", "--said", "ok staging");
  assert.equal(a.status, 0, a.stderr);
  assert.equal(a.stdout.trim(), "O-001");
  const b = cli(root, "task", "order", "add", "--forbid", "--action", "deploy production", "--except", "none", "--said", "never without me");
  assert.equal(b.stdout.trim(), "O-002");
  assert.equal(cli(root, "task", "order", "revoke", "O-001", "--said", "stop").status, 0);
  const t = text(root);
  assert.match(t, /^# Standing orders\n/);
  assert.ok(t.includes(`\n${orders.ORDERS_MARKER}\n`));
  assert.match(t, /^- O-001 · \d{4}-\d{2}-\d{2} · allow · deploy staging · except: Fridays · said: ok staging$/m);
  assert.match(t, /^- O-002 · \d{4}-\d{2}-\d{2} · forbid · deploy production · except: none · said: never without me$/m);
  assert.match(t, /^- O-001 → revoked · \d{4}-\d{2}-\d{2} · said: stop$/m);
  const list = cli(root, "task", "order");
  assert.equal(list.status, 0);
  assert.ok(list.stdout.includes("O-002") && !list.stdout.includes("O-001"), list.stdout);
  assert.match(list.stdout, /active 1 · revoked 1/);
  assert.deepEqual(orders.parseOrders(t).issues, []);
});

test("ORDER-AC-02 every refused add or revoke exits 1, names the cause and leaves the file unchanged", async () => {
  const { root } = await repo({ [FILE]: `${HEAD}${order(1)}` });
  const before = text(root);
  const fake = `sk-${"a1B2".repeat(10)}`;
  const run = (...a) => cli(root, "task", "order", ...a);
  const ok = ["--action", "act", "--except", "none", "--said", "yes"];
  const cases = [
    [["add", "--allow", "--forbid", ...ok], /exactly one of --allow and --forbid/],
    [["add", ...ok], /exactly one of --allow and --forbid/],
    [["add", "--allow", "--action", "act", "--except", "none", "--said", ""], /--said is empty/],
    [["add", "--allow", "--action", "a · b", "--except", "none", "--said", "yes"], /must not contain/],
    [["add", "--allow", "--action", "act", "--except", "none", "--said", `key ${fake}`], /secret/],
    [["add", "--allow", "--action", "act", "--said", "yes"], /--except is empty/],
    [["revoke", "O-009", "--said", "stop"], /no order O-009/],
  ];
  for (const [args, re] of cases) {
    const r = run(...args);
    assert.equal(r.status, 1, `${args.join(" ")}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, re, args.join(" "));
    assert.equal(text(root), before, `unchanged after ${args.join(" ")}`);
    assert.ok(!r.stderr.includes(fake), "the secret value is never printed");
  }
  assert.equal(run("revoke", "O-001", "--said", "stop").status, 0);
  const revoked = text(root);
  const twice = run("revoke", "O-001", "--said", "again");
  assert.equal(twice.status, 1);
  assert.match(twice.stderr, /already revoked/);
  assert.equal(text(root), revoked);
  // a project's own secret pattern is refused too
  const own = await planRepo({ config: { policies: { secrets: { extraPatterns: ["ZZ-[0-9]{4}"] } } }, cards: [{ id: "T-M1-01" }] });
  const leak = cli(own.root, "task", "order", "add", "--allow", "--action", "act ZZ-1234", "--except", "none", "--said", "yes");
  assert.equal(leak.status, 1);
  assert.match(leak.stderr, /custom pattern 1/);
  assert.equal(existsSync(join(own.root, FILE)), false);
});

test("ORDER-AC-03 a live card without orders, with a revoked, a forbid or an unknown order, orders without live and live: yes are plan issues; a valid live card is not", async () => {
  const ids = ["T-M1-01", "T-M1-02", "T-M1-03", "T-M1-04", "T-M1-05", "T-M1-06", "T-M1-07"];
  const log = `${HEAD}${order(1)}${order(2)}${order(3, "forbid")}- O-002 → revoked · 2026-01-02 · said: stop\n`;
  const { root, config } = await repo({ [FILE]: log }, ids.map((id) => ({ id })));
  const lines = ["live: true\n", "live: true\norders:\n  - O-002\n", "live: true\norders:\n  - O-003\n", "live: true\norders:\n  - O-009\n", "orders:\n  - O-001\n", 'live: "yes"\n', "live: true\norders:\n  - O-001\n"];
  ids.forEach((id, i) => write(root, `docs/plan/tasks/M1/${id}.md`, liveCard(id, lines[i])));
  const plan = loadPlan(root, config);
  const counts = ids.map((id) => issuesOf(root, config, id));
  assert.deepEqual(counts.map((c) => c.length), [1, 1, 1, 1, 1, 1, 0], counts.flat().join("\n"));
  assert.match(counts[0][0], /a live card needs orders: naming active allow orders \(docs\/plan\/orders\.md\) — it names no order/);
  assert.match(counts[1][0], /O-002 was revoked/);
  assert.match(counts[2][0], /O-003 is a forbid order/);
  assert.match(counts[3][0], /O-009 does not exist/);
  assert.match(counts[4][0], /not live: true/);
  assert.match(counts[5][0], /live must be true or false/);
  assert.equal(plan.cards.get("T-M1-07").live, true);
  const check = cli(root, "task", "state", "--check");
  assert.equal(check.status, 1);
  assert.match(check.stderr + check.stdout, /T-M1-01\.md/);
  // a file that breaks the format is a plan issue with its line number
  write(root, FILE, `${log}not an order\n`);
  assert.ok(loadPlan(root, config).issues.some((i) => /orders\.md:\d+: not an order/.test(i)));
  // an empty revocation said: and an escape character are issues too
  const bad = orders.parseOrders(`${HEAD}${order(1)}- O-001 → revoked · 2026-01-02 · said: \n${order(2)}- O-002 → revoked · 2026-01-02 · said: stop\u001b[0m\n`);
  assert.match(bad.issues.join("\n"), /empty said/);
  assert.match(bad.issues.join("\n"), /control or escape/);
});

test("ORDER-AC-04 task:verify of a started live card refuses before any command when its order was revoked since, naming the order", async () => {
  const { root, config } = await repo({ [FILE]: `${HEAD}${order(1)}` });
  write(root, "docs/plan/tasks/M1/T-M1-01.md", liveCard("T-M1-01", "live: true\norders:\n  - O-001\n"));
  commitAll(root, "live card");
  const ctx = fakeCtx(root, config);
  task.startCard(ctx, "T-M1-01");
  assert.equal(cli(root, "task", "order", "revoke", "O-001", "--said", "stop").status, 0);
  await assert.rejects(task.verifyCard(ctx, "T-M1-01"), /O-001 was revoked/);
  assert.deepEqual(ctx.ran, []);
  // starting it again is refused the same way
  assert.throws(() => task.startCard(fakeCtx(root, config), "T-M1-01", { restart: true }), /O-001 was revoked/);
});

test("ORDER-AC-05 the session summary shows the active-orders line, and no line when none is active", async () => {
  const one = await repo({ [FILE]: `${HEAD}${order(1)}${order(2)}- O-002 → revoked · 2026-01-02 · said: stop\n` });
  assert.match(sessionContext(loadPlan(one.root, one.config)), /^Standing orders: 1 active — act only inside them \(docs\/plan\/orders\.md\)$/m);
  const none = await repo();
  assert.doesNotMatch(sessionContext(loadPlan(none.root, none.config)), /Standing orders/);
  const gone = await repo({ [FILE]: `${HEAD}${order(1)}- O-001 → revoked · 2026-01-02 · said: stop\n` });
  assert.doesNotMatch(sessionContext(loadPlan(gone.root, gone.config)), /Standing orders/);
});

test("ORDER-AC-06 in a lane worktree add and revoke are refused with the main-folder command and nothing is written; the listing still works", async () => {
  const made = await planRepo({ config: { workflow: { lanes: { code: 2, main: 1 } } }, cards: [{ id: "T-M1-01", touch: ["src/**"] }] });
  const ev = task.startCard(fakeCtx(made.root, made.config), "T-M1-01", { worktree: true });
  const lane = join(made.root, ev.worktree);
  const a = cli(lane, "task", "order", "add", "--allow", "--action", "act", "--except", "none", "--said", "yes");
  assert.equal(a.status, 1);
  assert.match(a.stderr, /worktree of lane 1, card T-M1-01/);
  assert.match(a.stderr, /run node tools\/saf\/bin\/saf\.mjs task order add --allow\|--forbid/);
  assert.match(a.stderr, /orders come only from the owner/);
  assert.equal(existsSync(join(lane, FILE)), false);
  assert.equal(existsSync(join(made.root, FILE)), false);
  assert.equal(cli(lane, "task", "order", "revoke", "O-001", "--said", "x").status, 1);
  assert.equal(cli(lane, "task", "order").status, 0);
  assert.equal(cli(made.root, "task", "order", "add", "--allow", "--action", "act", "--except", "none", "--said", "yes").status, 0);
});
