import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { closeSync, copyFileSync, ftruncateSync, mkdirSync, openSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, git, gitRepo, lib, write } from "../helpers.mjs";

/** `task:privacy` (docs/specs/privacy-lint.md rules 1-7). Temporary repositories; every value is made up; images are built here. */
const priv = await lib("privacy.mjs");
const cfg = await lib("config.mjs");
const { planSetup } = await lib("generate.mjs");
after(cleanup);

const BIN = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const FIX = join(REPO, "test", "fixtures", "privacy");
const read = (rel) => readFileSync(join(REPO, rel), "utf8").replace(/\r\n/g, "\n");
const run = (root, ...args) => spawnSync(process.execPath, [BIN, "task", "privacy", ...args], { cwd: root, encoding: "utf8" });
const json = (r) => JSON.parse(r.stdout);

/** A committed repository with the saf config and the named fixture files. */
function repo({ fixtures = [], config = {}, files = {} } = {}) {
  const root = gitRepo();
  write(root, "saf.config.json", { version: 1, stack: { packageManager: "none" }, ...config });
  for (const f of fixtures) {
    mkdirSync(join(root, "data"), { recursive: true });
    copyFileSync(join(FIX, f), join(root, "data", f));
  }
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(join(root, rel, ".."), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  commitAll(root, "files");
  return root;
}

// ── image builders (no pixels: only the metadata the lint reads) ────────────
const u32 = (n) => Buffer.from([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const pngChunk = (type, data) => Buffer.concat([u32(data.length), Buffer.from(type, "latin1"), data, u32(0)]);
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const png = (...chunks) => Buffer.concat([PNG_SIG, pngChunk("IHDR", Buffer.alloc(13)), ...chunks, pngChunk("IDAT", Buffer.alloc(4)), pngChunk("IEND", Buffer.alloc(0))]);
const textChunk = (keyword, value) => pngChunk("tEXt", Buffer.concat([Buffer.from(keyword, "latin1"), Buffer.from([0]), Buffer.from(value, "latin1")]));
/** A little-endian TIFF block whose IFD0 points at a GPS IFD holding `tags`. */
function tiff(tags) {
  const w16 = (n) => Buffer.from([n & 255, n >> 8]);
  const w32 = (n) => Buffer.from([n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255]);
  const entry = (tag, value) => Buffer.concat([w16(tag), w16(4), w32(1), w32(value)]);
  const head = Buffer.concat([Buffer.from("II"), w16(42), w32(8)]);
  const ifd0 = Buffer.concat([w16(1), entry(0x8825, 8 + 2 + 12 + 4), w32(0)]);
  const gps = Buffer.concat([w16(tags.length), ...tags.map((t) => entry(t, 0)), w32(0)]);
  return Buffer.concat([head, ifd0, gps]);
}
const jpeg = (exif) => {
  const body = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), exif]);
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255]), body, Buffer.from([0xff, 0xda, 0x00, 0x02, 0xff, 0xd9])]);
};

test("PRIV-AC-01 the fixture with an e-mail, a phone, a Thai id and a card gives four findings with masked values; exit 1", () => {
  const root = repo({ fixtures: ["personal.txt"] });
  const r = run(root, "--json");
  assert.equal(r.status, 1);
  const out = json(r);
  assert.deepEqual(out.findings.map((f) => [f.file, f.line, f.kind]), [["data/personal.txt", 2, "email"], ["data/personal.txt", 3, "phone"], ["data/personal.txt", 4, "thai-id"], ["data/personal.txt", 5, "card"]]);
  assert.deepEqual(out.counts, { email: 1, phone: 1, "thai-id": 1, card: 1 });
  for (const secret of ["somchai@gmail.com", "+66 81 234 5678", "1101700230708", "4111 1111 1111 1111"]) assert.ok(!r.stdout.includes(secret) && !r.stderr.includes(secret), "no whole value is printed");
  const text = run(root);
  assert.equal(text.status, 1);
  assert.match(text.stdout, /^data\/personal\.txt:2 email .\*\*\*../m);
  assert.match(text.stderr, /✗ task:privacy: 4 finding\(s\) \(1 email, 1 phone, 1 thai-id, 1 card\) in 2 scanned file/);
  for (const secret of ["somchai", "gmail", "81 234", "1101700230708", "1111 1111"]) assert.ok(!text.stdout.includes(secret) && !text.stderr.includes(secret), `the text output hides ${secret}`);
});

test("PRIV-AC-02 an example.com address, a Thai id with a wrong check digit, 192.0.2.10, 10.0.0.5 and a 555-01xx phone give no finding; exit 0", () => {
  const root = repo({ fixtures: ["allowed.txt"] });
  const r = run(root);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /✓ task:privacy: 0 findings in 2 scanned file/);
  // the same file with a public address does give one finding: the lint is not blind to ipv4
  const bad = repo({ files: { "a.txt": "server 8.8.4.4 here\n" } });
  assert.deepEqual(json(run(bad, "--json")).findings.map((f) => f.kind), ["ipv4"]);
});

test("PRIV-AC-03 a JPEG with EXIF GPS tags and a PNG with an e-mail text chunk give two findings (gps, email); a clean PNG none; a broken header is one note", () => {
  const root = repo({
    files: {
      "img/gps.jpg": jpeg(tiff([1, 2, 3, 4])),
      "img/mail.png": png(textChunk("Comment", "from somchai@gmail.com")),
      "img/clean.png": png(textChunk("Software", "made-up tool 1.0")),
      "img/broken.png": Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0xff, 0xff, 0x49, 0x44, 0x41, 0x54]),
    },
  });
  const r = run(root, "--json");
  assert.equal(r.status, 1);
  const out = json(r);
  assert.deepEqual(out.findings.map((f) => [f.file, f.kind]), [["img/gps.jpg", "gps"], ["img/mail.png", "email"]]);
  assert.deepEqual(out.notes, [{ file: "img/broken.png", note: "could not read metadata", unread: false }]);
  assert.ok(!r.stdout.includes("somchai@gmail.com"));
  assert.ok(run(root).stdout.includes("img/broken.png: could not read metadata"));
});

test("PRIV-AC-04 workflow.privacy.allow with the e-mail leaves three findings on the first fixture; a /regex/ entry and workflow.privacy.skip work too", () => {
  const root = repo({ fixtures: ["personal.txt"], config: { workflow: { privacy: { allow: ["somchai@gmail.com"] } } } });
  const out = json(run(root, "--json"));
  assert.deepEqual(out.findings.map((f) => f.kind), ["phone", "thai-id", "card"]);
  const rx = repo({ fixtures: ["personal.txt"], config: { workflow: { privacy: { allow: ["/^[a-z]+@gmail\\.com$/", "/^\\+66/"] } } } });
  assert.deepEqual(json(run(rx, "--json")).findings.map((f) => f.kind), ["thai-id", "card"]);
  const skip = repo({ fixtures: ["personal.txt"], config: { workflow: { privacy: { skip: ["data/**"] } } } });
  const r = run(skip);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /0 findings in 1 scanned file/);
});

test("PRIV-AC-05 an untracked file with an e-mail is not scanned", () => {
  const root = repo({ files: { "tracked.txt": "nothing here\n" } });
  writeFileSync(join(root, "untracked.txt"), "write to somchai@gmail.com\n");
  assert.equal(git(root, "status", "--porcelain").includes("untracked.txt"), true);
  const r = run(root);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /0 findings in 2 scanned file/);
});

test("PRIV-AC-06 the setup skill, docs/releasing.md, the qa-runner agent and its template, and the plan README name task:privacy", () => {
  assert.ok(read("kit/claude/skills/saf-setup/SKILL.md").includes("`task:privacy`"));
  assert.match(read("docs/releasing.md"), /npm run task:privacy/);
  const rendered = planSetup(REPO, JSON.parse(readFileSync(join(REPO, "saf.config.json"), "utf8"))).actions;
  const content = (p) => rendered.find((a) => a.path === p).content;
  assert.ok(content(".claude/agents/qa-runner.md").includes("npm run task:privacy"), "the rendered qa-runner names the command");
  assert.ok(read(".claude/agents/qa-runner.md").includes("npm run task:privacy"), "this repository's qa-runner names the command");
  assert.ok(read("kit/tools-saf/templates/agents/qa-runner.md").includes("{{cmd.taskPrivacy}}"));
  for (const lang of ["en", "th"]) assert.ok(read(`kit/tools-saf/templates/${lang}/docs/plan/README.md`).includes("{{cmd.taskPrivacy}}"), `${lang} plan README template`);
  for (const f of ["docs/plan/README.md", "examples/todo-api/docs/plan/README.md"]) assert.ok(read(f).includes("`npm run task:privacy` as the command of an exit gate"), f);
  for (const lang of ["en", "th"]) assert.ok(read(`kit/tools-saf/templates/${lang}/CLAUDE.template.md`).includes("{{cmd.taskPrivacy}}"), `${lang} CLAUDE template lists the command`);
});

test("PRIV rule 2 the checks: Thai id check digit, Luhn, ranges, masks and overlaps", () => {
  assert.equal(priv.validThaiId("1101700230708"), true);
  assert.equal(priv.validThaiId("1101700230709"), false);
  assert.equal(priv.validThaiId("0101700230708"), false, "the first digit is 1-8");
  assert.equal(priv.validLuhn("4111111111111111"), true);
  assert.equal(priv.validLuhn("4111111111111112"), false);
  const kinds = (line, allow) => priv.scanLine(line, priv.allowTesters(allow)).map((f) => f.kind);
  assert.deepEqual(kinds("a 081-234-5678 b"), ["phone"]);
  assert.deepEqual(kinds("ip 172.16.4.4 and 172.32.4.4"), ["ipv4"]);
  assert.deepEqual(kinds("ip 1.2.3.400"), []);
  assert.deepEqual(kinds("mail x@sub.example.org"), []);
  assert.deepEqual(kinds("id 1-1017-00230-70-8"), ["thai-id"], "a formatted id is read once, not again as a phone or card");
  assert.deepEqual(kinds("v 1101700230708", ["1101700230708"]), [], "an allowed value keeps its place and is not re-read");
  assert.deepEqual(kinds('"sha": "a8127542155169aa2fe926424a9ced6f3349c480"'), [], "digits inside a hex hash are not an id or a card");
  assert.deepEqual(kinds('"head": "2bd64b99d7943444d7806f61356ab06756d94132"'), []);
  assert.deepEqual(kinds("mail test@example.invalid and a@b.test"), [], "reserved test top-level names never count");
  assert.equal(priv.maskValue("somchai@gmail.com").includes("somchai"), false);
  assert.equal(priv.maskValue("123456789"), "***", "a short value hides entirely");
});

test("PRIV rule 5 usage errors exit 2: another option, a repeated --json, an argument; nothing is scanned", () => {
  const root = repo({ files: { "a.txt": "x\n" } });
  for (const args of [["--all"], ["--json", "--json"], ["somefile"], ["--json=1"]]) {
    const r = run(root, ...args);
    assert.equal(r.status, 2, args.join(" "));
    assert.match(r.stderr, /usage: .*task:?\s?privacy \[--json\]/);
    assert.equal(r.stdout, "");
  }
});

test("PRIV rule 1 a binary file that is not an image is not read; a lock file and CRLF lines are scanned like any file; nothing else is skipped in silence", () => {
  const root = repo({
    files: {
      "bin.dat": Buffer.concat([Buffer.from("somchai@gmail.com"), Buffer.from([0, 1, 2])]),
      "package-lock.json": "somchai@gmail.com\n",
      "crlf.txt": "ok\r\nwrite somchai@gmail.com\r\n",
    },
  });
  const out = json(run(root, "--json"));
  assert.deepEqual(out.findings.map((f) => [f.file, f.line, f.kind]), [["crlf.txt", 2, "email"], ["package-lock.json", 1, "email"]]);
  assert.deepEqual(out.notes, []);
  const skipped = repo({ files: { "package-lock.json": "somchai@gmail.com\n" }, config: { workflow: { privacy: { skip: ["package-lock.json"] } } } });
  assert.equal(run(skipped).status, 0, "a project skips a lock file by naming it in workflow.privacy.skip");
});

test("PRIV rule 1 a file above PRIVACY_LIMITS.maxBytes, a folder entry, a link and a tracked file that is gone are each named in a note; the large and the gone file exit 1", () => {
  const root = repo({ files: { "ok.txt": "fine\n", "gone.txt": "bye\n" } });
  const fd = openSync(join(root, "big.txt"), "w");
  ftruncateSync(fd, priv.PRIVACY_LIMITS.maxBytes + 1);
  closeSync(fd);
  const nested = join(root, "nested");
  mkdirSync(nested);
  gitRepo(nested);
  writeFileSync(join(nested, "a.txt"), "x\n");
  commitAll(nested, "inner");
  let link = false;
  try {
    symlinkSync(join(root, "ok.txt"), join(root, "link.txt"));
    link = true;
  } catch {
    // a platform without symlinks: the other notes still hold
  }
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "more");
  rmSync(join(root, "gone.txt"));
  const r = run(root, "--json");
  assert.equal(r.status, 1);
  const out = json(r);
  assert.deepEqual(out.findings, []);
  const byFile = Object.fromEntries(out.notes.map((n) => [n.file, n]));
  assert.match(byFile["big.txt"].note, /larger than PRIVACY_LIMITS\.maxBytes/);
  assert.equal(byFile["big.txt"].unread, true);
  assert.match(byFile["gone.txt"].note, /^not read/);
  assert.equal(byFile["gone.txt"].unread, true);
  assert.match(byFile.nested.note, /a link or a folder/);
  assert.equal(byFile.nested.unread, false);
  if (link) assert.match(byFile["link.txt"].note, /a link or a folder/);
  assert.equal(out.unread, 2);
  const text = run(root);
  assert.match(text.stderr, /✗ task:privacy: 2 file\(s\) not read · 0 findings in /);
  assert.match(text.stdout, /^big\.txt: not read \(larger than/m);
});

test("PRIV rule 3 a metadata block above PRIVACY_LIMITS.maxChunk and an image with more chunks than PRIVACY_LIMITS.maxChunks are named in a note", () => {
  const huge = pngChunk("tEXt", Buffer.concat([Buffer.from("k\0"), Buffer.alloc(priv.PRIVACY_LIMITS.maxChunk + 1, 65)]));
  const many = png(...Array.from({ length: priv.PRIVACY_LIMITS.maxChunks + 1 }, () => pngChunk("tIME", Buffer.alloc(7))));
  const root = repo({ files: { "huge.png": png(huge), "many.png": many } });
  const out = json(run(root, "--json"));
  const notes = Object.fromEntries(out.notes.map((n) => [n.file, n.note]));
  assert.match(notes["huge.png"], /larger than PRIVACY_LIMITS\.maxChunk was not read/);
  assert.match(notes["many.png"], /more than PRIVACY_LIMITS\.maxChunks chunks/);
});

test("PRIV rule 3 a broken image keeps the findings read before the break and adds the note: a truncated PNG with an e-mail in tEXt exits 1", () => {
  const whole = png(textChunk("Comment", "from somchai@gmail.com"));
  const root = repo({ files: { "cut.png": whole.subarray(0, whole.length - 9) } });
  const r = run(root, "--json");
  assert.equal(r.status, 1);
  const out = json(r);
  assert.deepEqual(out.findings.map((f) => [f.file, f.kind]), [["cut.png", "email"]]);
  assert.deepEqual(out.notes.map((n) => n.note), ["could not read metadata"]);
});

test("PRIV rule 2 the whole line is read: a value after 10000 characters is found, and a card inside a longer run of digit groups is found", () => {
  const long = `${"x ".repeat(5000)}somchai@gmail.com`;
  assert.deepEqual(priv.scanLine(long).map((f) => f.kind), ["email"]);
  assert.deepEqual(priv.scanLine("card 4111 1111 1111 1111 123").map((f) => f.kind), ["card"]);
  assert.deepEqual(priv.scanLine("qty 2 4111111111111111").map((f) => f.kind), ["card"]);
  assert.deepEqual(priv.scanLine("table 4 5 6 7 8 9 1 2 3 4 5 6 7 8").map((f) => f.kind), [], "single digits in a table are not a card");
  const slow = Date.now();
  priv.scanLine("1 ".repeat(200000));
  priv.scanLine(`${"a".repeat(200000)}@${"b.".repeat(50000)}`);
  assert.ok(Date.now() - slow < 5000, "a very long line is read in linear time");
});

test("PRIV rule 2 Bangkok phone numbers match with dashes and with spaces; an image suffix and the git SSH user are not e-mail addresses", () => {
  assert.deepEqual(priv.scanLine("call 02-123-4567 now").map((f) => f.kind), ["phone"]);
  assert.deepEqual(priv.scanLine("call 02 123 4567 now").map((f) => f.kind), ["phone"]);
  assert.deepEqual(priv.scanLine("img logo@2x.png and git clone git@github.com:team/repo.git").map((f) => f.kind), []);
  assert.deepEqual(priv.scanLine("mail somchai@gmail.com").map((f) => f.kind), ["email"]);
  assert.deepEqual(priv.scanLine("mail sales@gmail.com.png").map((f) => f.kind), [], "the suffix decides, as for logo@2x.png");
});

test("PRIV rule 5 a bad workflow.privacy exits 2 with the problem named; a skip glob ending in / skips everything below; paths print without bidirectional controls", () => {
  const bad = repo({ files: { "a.txt": "x\n" }, config: { workflow: { privacy: { allow: ["/(/"] } } } });
  const r = run(bad);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /workflow\.privacy\.allow\[0\]/);
  const dir = repo({ files: { "data/x.txt": "somchai@gmail.com\n", "other.txt": "somchai@gmail.com\n" }, config: { workflow: { privacy: { skip: ["data/"] } } } });
  assert.deepEqual(json(run(dir, "--json")).findings.map((f) => f.file), ["other.txt"]);
  assert.equal(priv.printable("a\u202eb\u2066c\u0007d"), "a?b?c?d");
});

test("PRIV rule 4 the config refuses a skip glob that leaves the repository and an allow regex that does not compile; the schema takes only lists of texts", () => {
  const problems = (privacy) => priv.privacyProblems(privacy);
  assert.equal(problems({ skip: ["a/**"], allow: ["x@y.zz", "/^a+$/"] }).length, 0);
  assert.equal(problems({ skip: ["../x"] }).length, 1);
  assert.equal(problems({ skip: ["/etc/x"] }).length, 1);
  assert.equal(problems({ skip: ["C:/x"] }).length, 1);
  assert.equal(problems({ skip: ["a\\b"] }).length, 1);
  assert.equal(problems({ allow: ["/(/"] }).length, 1);
  assert.equal(problems({ allow: ["/" + "a".repeat(300) + "/"] }).length, 1);
  assert.ok(cfg.validateConfig({ version: 1, workflow: { privacy: { skip: ["../x"] } } }).length > 0);
  assert.ok(cfg.validateConfig({ version: 1, workflow: { privacy: { allow: "a@b.cc" } } }).length > 0);
  assert.ok(cfg.validateConfig({ version: 1, workflow: { privacy: { other: [] } } }).length > 0);
  assert.deepEqual(cfg.validateConfig({ version: 1, workflow: { privacy: { skip: ["a/**"], allow: ["/x/"] } } }), []);
  assert.deepEqual(cfg.resolveConfig({ version: 1 }).workflow.privacy, { skip: [], allow: [] });
  assert.equal(cfg.ENGINE_SCRIPTS["task:privacy"], "task privacy");
});

test("PRIV rule 3 a PNG written with no text chunk, a WebP with GPS EXIF and a PNG cut off in a header and one whose chunk runs past its end are read without a crash", () => {
  const root = repo({
    files: {
      "a.png": png(),
      "cut.png": Buffer.concat([PNG_SIG, u32(9999), Buffer.from("tEXt")]),
      "past.png": Buffer.concat([PNG_SIG, u32(50), Buffer.from("tEXt"), Buffer.alloc(20)]),
      "w.webp": Buffer.concat([Buffer.from("RIFF"), u32(0), Buffer.from("WEBP"), Buffer.from("EXIF"), Buffer.from([tiff([2]).length, 0, 0, 0]), tiff([2])]),
    },
  });
  const out = json(run(root, "--json"));
  assert.deepEqual(out.findings.map((f) => [f.file, f.kind]), [["w.webp", "gps"]]);
  assert.deepEqual(out.notes.map((n) => n.file), ["cut.png", "past.png"]);
});
