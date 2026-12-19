import { createRequire } from "node:module";
import { lstatSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, join, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { frontmatter, sections } from "./markdown.mjs";
import { TASTE_LIMITS } from "./reviews.mjs";
import { CSS, el, esc } from "./viewer.mjs";
import { textFor } from "./text.mjs";
import { parseYaml } from "./yaml.mjs";

/**
 * Design files — where they live, the mock check (`task:mocks`, rules 5–8) and the review page (`task:page`, rules 9–13). Spec: docs/specs/ux-loop.md.
 * A review kind is ONE entry of REVIEW_PAGES: no code outside the table names a kind (M7 adds `art`).
 */

export const DESIGN_DIRS = { mocks: "docs/design/mocks", reviews: "docs/design/reviews" };

/** The widths a mock is shot at (`<option>/<width>.png`) and the viewport height; the page is shot full height. */
export const MOCK_VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];

/** The level-2 headings `brief.md` of a mock set must have (compared without case). */
export const MOCK_BRIEF_HEADINGS = ["Purpose", "Options", "Tokens", "Copy", "States"];

/** Files of an option that are read for an external address (rule 6) · `xmlnsHosts`: addresses that are exempt only as the value of an `xmlns` attribute (a namespace name is not a fetch). */
export const MOCK_SCAN = { extensions: [".html", ".htm", ".css", ".svg", ".js", ".mjs"], maxBytes: 2_000_000, xmlnsHosts: ["www.w3.org"] };

/** What a browser context of the shots is created with: no network at all, no service worker. */
export const SHOT_CONTEXT = { offline: true, serviceWorkers: "block" };

/** A text for the terminal: control characters written out as \xNN. */
export const visible = (s) => String(s).replace(/[\u0000-\u001f\u007f]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`);

/** A value for a POSIX shell command line: single quotes, an inner `'` written as '\\''. */
export const shellQuote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

/** The modules that are the project's own Playwright, in the order they are tried. */
export const PLAYWRIGHT_MODULES = ["playwright", "@playwright/test"];

/** Limits of a review file. `words`: the most words in one cell of the axes table. */
export const PAGE_LIMITS = { words: 25 };

export const SUBJECTS = ["mock", "build"];
export const RESULTS = ["pass", "fail"];

/**
 * kind → axes (in table order) · `labels`: language → axis → label (the pass rule is in the label; a language the table lacks reads `en`)
 * · `kindLabel` · `blocking`: a finding of this severity or higher fails the review · `maxSeverity`.
 */
export const REVIEW_PAGES = {
  ux: {
    axes: ["heuristics", "accessibility", "design-system", "states", "pick-match"],
    kindLabel: { en: "UX review", th: "รีวิว UX" },
    labels: {
      en: {
        heuristics: "Heuristics — no problem of severity 3 (NN/g scale 0–3)",
        accessibility: "Accessibility — no WCAG A/AA violation; focus, target size, keyboard and contrast checked",
        "design-system": "Design system — no raw colour or size value where a token exists",
        states: "States — loading, empty, error, success and disabled all shown",
        "pick-match": "Pick match — follows the picked option, or names the difference",
      },
      th: {
        heuristics: "หลักการใช้งาน — ไม่มีปัญหาระดับ 3 (สเกล NN/g 0–3)",
        accessibility: "การเข้าถึง — ไม่มีข้อผิดพลาด WCAG A/AA · ตรวจโฟกัส ขนาดปุ่ม คีย์บอร์ด คอนทราสต์แล้ว",
        "design-system": "ดีไซน์ซิสเต็ม — ไม่มีค่าสีหรือขนาดดิบในที่ที่มีโทเค็น",
        states: "สถานะ — แสดงครบ กำลังโหลด · ว่าง · ผิดพลาด · สำเร็จ · ปิดใช้งาน",
        "pick-match": "ตรงกับที่เลือก — ทำตามตัวเลือกที่เลือก หรือบอกความต่าง",
      },
    },
    blocking: 3,
    maxSeverity: 3,
  },
  art: {
    axes: ["brief", "reference", "quality", "consistency", "rights"],
    kindLabel: { en: "Art review", th: "รีวิวงานภาพ" },
    labels: {
      en: {
        brief: "Brief — meets the purpose, size, format and states",
        reference: "Reference — matches the approved reference images",
        quality: "Quality — clean edges, legible details and no visible artifacts",
        consistency: "Consistency — fits the visual style of the set and existing art",
        rights: "Rights — permitted use of sources and outputs is documented",
      },
      th: {
        brief: "โจทย์ — ตรงกับจุดประสงค์ ขนาด รูปแบบ และสถานะที่ต้องใช้",
        reference: "ภาพอ้างอิง — ตรงกับภาพอ้างอิงที่อนุมัติ",
        quality: "คุณภาพ — ขอบเรียบร้อย รายละเอียดชัดเจน และไม่มีรอยผิดเพี้ยน",
        consistency: "ความสม่ำเสมอ — เข้ากับสไตล์ของชุดภาพและงานเดิม",
        rights: "สิทธิ์ — มีบันทึกสิทธิ์การใช้ต้นทางและภาพที่ได้",
      },
    },
    blocking: 3,
    maxSeverity: 3,
  },
};

const wordCount = (s) => s.split(/\s+/).filter(Boolean).length;
const SEPARATOR = /^:?-{2,}:?$/;
const ABSOLUTE = /^([\\/]|[A-Za-z]:)/;
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;

/** The verdict of rule 11: `fail` when an axis fails or a finding reaches `blocking`. */
export const computeVerdict = (axes, findings, page) => (axes.some((a) => a.result === "fail") || findings.some((f) => f.severity >= page.blocking) ? "fail" : "pass");

const tableCells = (text) => {
  const t = text.trim();
  if (!t.startsWith("|")) return null;
  return t.replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
};

/**
 * Review file text → `{ review }` or `{ problems: string[] }` (one line each, rules 9–11).
 * `opts.cards`: ids of the plan (a Set; no check when absent) · `opts.isFile(path)`: is this project-relative path a file inside the project
 * · `opts.pages`: the table (default REVIEW_PAGES) · `opts.dir`: folder of the review file, project-relative (the images get a `src` relative to it).
 */
export function parseReviewFile(text, file, opts = {}) {
  const pages = opts.pages ?? REVIEW_PAGES;
  const problems = [];
  const bad = (m) => problems.push(`${file}: ${m}`);
  const fm = frontmatter(text);
  if (!fm) return { problems: [`${file}: no front matter (card · kind · subject · verdict)`] };
  let data;
  try {
    data = parseYaml(fm.yaml) ?? {};
  } catch (e) {
    return { problems: [`${file}: front matter is not readable (${e.message})`] };
  }
  const str = (k) => (typeof data[k] === "string" ? data[k] : data[k] === undefined || data[k] === null ? "" : String(data[k]));
  const card = str("card");
  const kind = str("kind");
  const subject = str("subject");
  const verdict = str("verdict");
  if (opts.cards && !opts.cards.has(card)) bad(`unknown card "${card}"`);
  const page = Object.hasOwn(pages, kind) ? pages[kind] : null;
  if (!page) bad(`unknown kind "${kind}" (known: ${Object.keys(pages).join(", ")})`);
  if (!SUBJECTS.includes(subject)) bad(`subject must be ${SUBJECTS.join(" or ")}, not "${subject}"`);
  if (!RESULTS.includes(verdict)) bad(`verdict must be ${RESULTS.join(" or ")}, not "${verdict}"`);

  const secs = sections(text);
  const sec = (name) => [...secs].find(([k]) => k.trim().toLowerCase() === name)?.[1];
  const items = (name) =>
    (sec(name) ?? [])
      .filter((l) => !l.inFence && l.text.trim() !== "")
      .map((l) => ({ n: l.n, text: l.text.trim() }))
      .filter((l) => !/^([-*]\s+)?none\.?$/i.test(l.text));

  // ── axes ──
  const axes = [];
  if (!sec("axes")) bad("no ## Axes section");
  else {
    let rows = items("axes").map((l) => ({ n: l.n, cells: tableCells(l.text) }));
    for (const r of rows) if (!r.cells) bad(`line ${r.n}: an axes row is "| axis | pass or fail | short words |"`);
    rows = rows.filter((r) => r.cells);
    if (rows[1]?.cells.every((c) => SEPARATOR.test(c))) rows = rows.slice(2);
    else rows = rows.filter((r) => !r.cells.every((c) => SEPARATOR.test(c)) && r.cells[0]?.toLowerCase() !== "axis");
    const seen = new Set();
    let lastAxis = -1;
    for (const r of rows) {
      const [axis = "", result = "", words = ""] = r.cells;
      if (r.cells.length < 3) bad(`line ${r.n}: axis "${axis}" needs three cells: axis · pass or fail · short words`);
      const index = page?.axes.indexOf(axis);
      if (index === -1) bad(`line ${r.n}: axis "${axis}" is not an axis of kind ${kind}`);
      else if (seen.has(axis)) bad(`line ${r.n}: axis "${axis}" is repeated`);
      else if (index !== undefined) {
        if (index < lastAxis) bad(`line ${r.n}: axis "${axis}" is out of order (axis order: ${page.axes.join(", ")})`);
        lastAxis = Math.max(lastAxis, index);
      }
      seen.add(axis);
      if (!RESULTS.includes(result)) bad(`line ${r.n}: axis "${axis}" result must be pass or fail, not "${result}"`);
      if (wordCount(words) > PAGE_LIMITS.words) bad(`line ${r.n}: axis "${axis}" has ${wordCount(words)} words — at most ${PAGE_LIMITS.words}`);
      axes.push({ axis, result, words });
    }
    if (page) for (const a of page.axes) if (!seen.has(a)) bad(`axis "${a}" is missing from ## Axes`);
  }

  // ── images ──
  const images = [];
  if (!sec("images")) bad("no ## Images section");
  for (const l of items("images")) {
    const m = l.text.match(/^[-*]\s+(\S+)\s+[—–-]\s+(.+)$/);
    if (!m) {
      bad(`line ${l.n}: an image is "- <path> — <caption>"`);
      continue;
    }
    const [, path, caption] = m;
    if (ABSOLUTE.test(path) || path.includes("\\")) bad(`line ${l.n}: image "${path}" must be a relative path inside the project`);
    else if (SCHEME.test(path)) bad(`line ${l.n}: image "${path}" has a scheme — only a file of the project is allowed`);
    else {
      const norm = posix.normalize(path);
      if (norm === ".." || norm.startsWith("../")) bad(`line ${l.n}: image "${path}" leaves the project`);
      else if (opts.isFile && !opts.isFile(norm)) bad(`line ${l.n}: image "${path}" names no file`);
      else images.push({ path: norm, caption, src: posix.relative(opts.dir ?? ".", norm) });
    }
  }

  // ── findings ──
  const findings = [];
  if (!sec("findings")) bad("no ## Findings section");
  for (const l of items("findings")) {
    const m = l.text.match(/^[-*]\s+severity\s+(-?\d+)\s*[·:-]\s*(.+)$/i);
    if (!m) {
      bad(`line ${l.n}: a finding is "- severity <n> · <text>"`);
      continue;
    }
    const severity = Number(m[1]);
    if (page && (severity < 0 || severity > page.maxSeverity)) bad(`line ${l.n}: severity ${severity} is out of range 0..${page.maxSeverity}`);
    findings.push({ severity, text: m[2] });
  }

  if (page && RESULTS.includes(verdict)) {
    const computed = computeVerdict(axes, findings, page);
    if (computed !== verdict) bad(`verdict is ${verdict} but the axes and findings give ${computed}`);
  }
  if (problems.length) return { problems };
  return { review: { card, kind, subject, verdict, axes, images, findings, file } };
}

const imgSrc = (src) => (src.startsWith("../") ? "" : "./") + src.split("/").map((s) => (s === ".." ? s : encodeURIComponent(s))).join("/");

const PAGE_CSS = `${CSS}
main{overflow-wrap:anywhere}
th:first-child{width:45%}th:nth-child(2),td:nth-child(2){width:1%;white-space:nowrap}
.verdict{display:inline-block;padding:.2rem .8rem;border:2px solid currentColor;border-radius:.4rem;font-size:1.3rem;font-weight:700}
.groups{display:flex;flex-wrap:wrap;gap:1rem;align-items:flex-start}
.row{display:flex;flex-wrap:wrap;gap:.5rem;align-items:flex-start}.row img{box-sizing:border-box;max-width:100%;height:auto;border:1px solid #ccc}
figure{margin:0;min-width:0;max-width:100%}figcaption{font-weight:600;margin-bottom:.3rem}`;

/** Review (the `review` of parseReviewFile) → one HTML page in language `lang` (rule 12). Same input = same bytes. */
export function renderReviewPage(review, lang, pages = REVIEW_PAGES) {
  const t = textFor(lang).reviewPage;
  const page = pages[review.kind];
  if (!page) throw new Error(`no review kind ${review.kind}`);
  const pick = (table) => (table && Object.hasOwn(table, lang) ? table[lang] : table?.en) ?? {};
  const labels = pick(page.labels);
  const enLabels = page.labels?.en ?? {};
  const kindLabel = (Object.hasOwn(page.kindLabel ?? {}, lang) ? page.kindLabel[lang] : page.kindLabel?.en) ?? review.kind;
  const cls = review.verdict === "pass" ? "ok" : "bad";
  const byAxis = new Map(review.axes.map((a) => [a.axis, a]));
  const axisRows = page.axes.map((a) => {
    const row = byAxis.get(a);
    return el("tr", "", el("td", "", esc(labels[a] ?? enLabels[a] ?? a)) + el("td", row?.result === "pass" ? "ok" : "bad", esc(t.verdicts[row?.result] ?? row?.result ?? "—")) + el("td", "", esc(row?.words ?? "")));
  });
  const groups = [];
  for (const im of review.images) {
    let g = groups.find((x) => x.caption === im.caption);
    if (!g) groups.push((g = { caption: im.caption, items: [] }));
    g.items.push(im);
  }
  const figures = groups.map((g) => el("figure", "", el("figcaption", "", esc(g.caption)) + el("div", "row", g.items.map((im) => `<img src="${esc(imgSrc(im.src))}" alt="${esc(g.caption)}">`).join(""))));
  const findings = review.findings.map((f) => el("li", "", `${el("strong", "", esc(t.severity(f.severity)))} · ${esc(f.text)}`));
  const title = t.title(review.card, kindLabel);
  const body = [
    el("header", "", el("h1", "", esc(title)) + el("p", "", `${esc(t.subject[review.subject] ?? review.subject)} · ${esc(t.card)} ${esc(review.card)}`) + el("p", "", `${esc(t.verdict)}: ${el("span", `verdict ${cls}`, esc(t.verdicts[review.verdict] ?? review.verdict))}`)),
    el("section", "", el("h2", "", esc(t.axes)) + el("table", "", el("thead", "", el("tr", "", [t.axis, t.result, t.words].map((x) => el("th", "", esc(x))).join(""))) + el("tbody", "", axisRows.join("")))),
    el("section", "", el("h2", "", esc(t.images)) + (figures.length ? el("div", "groups", figures.join("")) : el("p", "muted", esc(t.noImages)))),
    el("section", "", el("h2", "", esc(t.findings)) + (findings.length ? el("ul", "", findings.join("")) : el("p", "muted", esc(t.noFindings)))),
    el("p", "muted", esc(t.note(review.file ?? t.fallbackFile))),
  ].join("\n");
  return `<!DOCTYPE html>\n<html lang="${esc(t.htmlLang)}"><head><meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; img-src 'self' file:; style-src 'unsafe-inline'">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${esc(title)}</title>\n<style>${PAGE_CSS}</style></head>\n<body><main>\n${body}\n</main></body></html>\n`;
}

// ── mocks (rules 5–8) ──

const kindOf = (path) => {
  try {
    const st = lstatSync(path);
    return st.isSymbolicLink() ? "link" : st.isDirectory() ? "dir" : st.isFile() ? "file" : "other";
  } catch {
    return null;
  }
};

/** Every regular file under `dir`, as posix paths relative to `base`, sorted; links and special files are skipped. */
function filesUnder(dir, base) {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith(".")) continue;
      const full = join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) out.push(relative(base, full).split(sep).join("/"));
    }
  };
  walk(dir);
  return out.sort();
}

const XMLNS_VALUE = new RegExp(`xmlns(?::[\\w.-]+)?\\s*=\\s*(["'])https?://(?:${MOCK_SCAN.xmlnsHosts.map((h) => h.replace(/\./g, "\\.")).join("|")})/[^"']*\\1`, "gi");

/**
 * Rule 5–6 for `docs/design/mocks/<card>/`: `{ problems, warnings, options }` — each option `{ name, index, files }` (files: project-relative, sorted).
 * `lang` picks the language of the lines. Reads only; writes nothing.
 */
export function checkMocks(root, card, lang = "en") {
  const t = textFor(lang).mocks;
  const dir = `${DESIGN_DIRS.mocks}/${card}`;
  const problems = [];
  const warnings = [];
  const options = [];
  if (kindOf(join(root, dir)) !== "dir") return { problems: [t.noFolder(dir)], warnings, options };
  const names = readdirSync(join(root, dir))
    .filter((n) => !n.startsWith(".") && kindOf(join(root, dir, n)) === "dir")
    .sort();
  if (names.length < TASTE_LIMITS.min) problems.push(t.tooFew(dir, names.length, TASTE_LIMITS.min));
  if (names.length > TASTE_LIMITS.max) problems.push(t.tooMany(dir, names.length, TASTE_LIMITS.max));
  for (const name of names) {
    const optDir = `${dir}/${name}`;
    const index = `${optDir}/index.html`;
    const files = filesUnder(join(root, optDir), root);
    let usable = false;
    if (kindOf(join(root, index)) === "file") {
      try {
        usable = readFileSync(join(root, index), "utf8").trim() !== "";
      } catch {}
    }
    if (!usable) problems.push(t.noIndex(index));
    for (const f of [optDir, ...files]) if (f.includes(",")) problems.push(t.comma(f));
    for (const f of files) {
      if (!MOCK_SCAN.extensions.some((x) => f.toLowerCase().endsWith(x))) continue;
      let text;
      try {
        const buf = readFileSync(join(root, f));
        if (buf.length > MOCK_SCAN.maxBytes) continue;
        text = buf.toString("utf8");
      } catch {
        continue;
      }
      text = text.replace(XMLNS_VALUE, "");
      if (/https?:\/\//i.test(text)) warnings.push(t.network(f));
    }
    options.push({ name, index, files });
  }
  const brief = `${dir}/brief.md`;
  if (kindOf(join(root, brief)) !== "file") problems.push(t.noBrief(brief));
  else {
    let text = "";
    try {
      text = readFileSync(join(root, brief), "utf8");
    } catch {}
    const have = new Set([...sections(text).keys()].map((k) => k.trim().toLowerCase()));
    for (const h of MOCK_BRIEF_HEADINGS) if (!have.has(h.toLowerCase())) problems.push(t.noHeading(brief, h));
  }
  return { problems, warnings, options };
}

/** The project's own Playwright module file, or null: resolved from the project's package.json and only when it sits inside the project (rule 7). */
export function findPlaywright(root) {
  const req = createRequire(join(resolve(root), "package.json"));
  let realRoot;
  try {
    realRoot = realpathSync(root);
  } catch {
    return null;
  }
  for (const name of PLAYWRIGHT_MODULES) {
    try {
      const file = realpathSync(req.resolve(name));
      if (file.startsWith(realRoot + sep)) return file;
    } catch {}
  }
  return null;
}

/**
 * Is this request URL a `file:` URL of a path inside the project, with no hidden part (a segment that starts with `.`: `.env`, `.git/…`)?
 * Every other request is aborted (rule 7). The path is compared after links are resolved.
 */
export function isProjectFileUrl(url, root) {
  if (!/^file:/i.test(url)) return false;
  try {
    const path = fileURLToPath(url);
    const realRoot = realpathSync(root);
    let real;
    try {
      real = realpathSync(path);
    } catch {
      try {
        real = join(realpathSync(dirname(path)), basename(path));
      } catch {
        real = resolve(path);
      }
    }
    const rel = relative(realRoot, real);
    if (rel === "") return true;
    if (rel === ".." || rel.startsWith(`..${sep}`) || resolve(rel) === rel) return false;
    return !rel.split(sep).some((seg) => seg.startsWith("."));
  } catch {
    return false;
  }
}

/** A mock asked for a file outside the allowed set while it was shot (not a browser fault). */
export class MockRequestError extends Error {}

const shotPath = (card, option, width) => `${DESIGN_DIRS.mocks}/${card}/${option}/${width}.png`;

/** The `<option>/<width>.png` targets that exist and are not a plain file (a link or a folder): one line each, nothing is written (rule 8). */
export function shotTargetProblems(root, card, options, lang = "en", viewports = MOCK_VIEWPORTS) {
  const t = textFor(lang).mocks;
  const out = [];
  for (const o of options)
    for (const v of viewports) {
      const rel = shotPath(card, o.name, v.width);
      const kind = kindOf(join(root, rel));
      if (kind && kind !== "file") out.push(t.shotTarget(rel));
    }
  return out;
}

/**
 * Rules 7–8: shoot every option at every width of MOCK_VIEWPORTS with the Playwright module at `playwrightFile`.
 * The browser contexts are offline, block service workers, abort every request that is not a visible file of the project, close every
 * WebSocket, and the run fails when a request for a `file:` URL outside that set is seen (a popup included).
 * Every shot is written to a hidden temporary name beside its target and moved into place only after all shots succeeded, so a failed run
 * never replaces or removes an earlier PNG. Resolves `{ written }` (project-relative PNG paths); on any failure removes this run's
 * temporary files and throws the original error.
 */
export async function shootMocks(root, card, options, playwrightFile, { viewports = MOCK_VIEWPORTS } = {}) {
  const mod = await import(pathToFileURL(playwrightFile).href);
  const chromium = mod.chromium ?? mod.default?.chromium;
  if (!chromium || typeof chromium.launch !== "function") throw new Error("this Playwright module has no chromium launcher");
  const shots = [];
  const violations = [];
  const assertQuiet = () => {
    if (violations.length) throw new MockRequestError(`a mock asked for a file outside the allowed set: ${visible(violations[0])}`);
  };
  let browser;
  try {
    browser = await chromium.launch();
    for (const v of viewports) {
      const context = await browser.newContext({ ...SHOT_CONTEXT, viewport: { width: v.width, height: v.height } });
      try {
        await context.route("**/*", async (route) => {
          if (isProjectFileUrl(route.request().url(), root)) await route.continue();
          else await route.abort();
        });
        if (typeof context.routeWebSocket === "function") await context.routeWebSocket(/.*/, (ws) => ws.close());
        context.on("request", (req) => {
          const url = req.url();
          if (/^file:/i.test(url) && !isProjectFileUrl(url, root)) violations.push(url);
        });
        for (const o of options) {
          const rel = shotPath(card, o.name, v.width);
          const tmp = join(root, dirname(rel), `.${v.width}-${process.pid}.png`);
          const page = await context.newPage();
          await page.goto(pathToFileURL(join(root, o.index)).href, { waitUntil: "load" });
          assertQuiet();
          rmSync(tmp, { force: true });
          shots.push({ rel, tmp });
          await page.screenshot({ path: tmp, fullPage: true, type: "png" });
          assertQuiet();
          await page.close?.();
        }
      } finally {
        try {
          await context.close?.();
        } catch {}
      }
    }
    for (const { rel, tmp } of shots) {
      const kind = kindOf(join(root, rel));
      if (kind && kind !== "file") throw new Error(textFor("en").mocks.shotTarget(rel));
      renameSync(tmp, join(root, rel));
    }
    return { written: shots.map((x) => x.rel) };
  } catch (e) {
    for (const { tmp } of shots) rmSync(tmp, { force: true });
    throw e;
  } finally {
    try {
      await browser?.close();
    } catch {}
  }
}
