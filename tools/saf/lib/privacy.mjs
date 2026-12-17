import { spawnSync } from "node:child_process";
import { closeSync, fstatSync, lstatSync, openSync, readSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { globToRegExp, toGlob } from "./glob.mjs";

/**
 * Privacy lint (docs/specs/privacy-lint.md): personal data in tracked files is found before a repository goes public.
 * Read only. Reports file:line, the kind and a masked value — never the whole value.
 * Text files: PRIVACY_PATTERNS. Images: metadata only (PNG text chunks, EXIF GPS in JPEG / PNG / WebP) — never pixels.
 */

/** Data, not logic: the limits of one scan. */
export const PRIVACY_LIMITS = {
  /** Files above this many bytes are skipped (rule 1). */
  maxBytes: 16 * 1024 * 1024,
  /** A metadata block (one PNG chunk, one EXIF block) above this many bytes is not read. */
  maxChunk: 256 * 1024,
  /** At most this many chunks / segments of one image are walked. */
  maxChunks: 4096,
  /** Bytes read to decide a file is binary. */
  sniffBytes: 8192,
  /** A `workflow.privacy` entry longer than this many characters is refused. */
  maxEntryChars: 200,
  /** A value shorter than this many characters is hidden entirely. */
  maskMin: 10,
  /** Characters of a longer value left visible at its start and at its end. */
  maskHead: 1,
  maskTail: 2,
  maskFill: "***",
  /** Card numbers: digits of one number (13-19), and the fewest digits of each group of a number written in groups. */
  cardDigits: [13, 19],
  cardGroupMin: 4,
  /** Thai national id: digits, and the group sizes of the written form 1-4-5-2-1 (a single group of 13 digits is read too). */
  thaiIdDigits: 13,
  thaiIdGroups: [1, 4, 5, 2, 1],
  /** Tracked files are listed through git with at most this many bytes of output. */
  maxListBytes: 256 * 1024 * 1024,
};

/** Image extensions whose metadata is read (rule 3). */
export const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp"];

/** What task:privacy says about a file it did not read or read only in part (the text after the file name). */
export const PRIVACY_NOTES = {
  unread: "not read (the file could not be opened or read)",
  large: "not read (larger than PRIVACY_LIMITS.maxBytes)",
  notPlain: "not read (a link or a folder, not a plain file)",
  metadata: "could not read metadata",
  chunk: "a metadata block larger than PRIVACY_LIMITS.maxChunk was not read",
  chunks: "more than PRIVACY_LIMITS.maxChunks chunks: the rest was not read",
};

/** Shapes that look like an e-mail address and are not personal: an image file suffix (`name@2x.png`), the SSH user `git` (`git@host`). */
export const EMAIL_NOT_PERSONAL = {
  tlds: ["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "ico", "bmp"],
  locals: ["git"],
};

/** The kind printed for GPS tags in image metadata. */
export const GPS_KIND = "gps";

/** Documentation values that never count (rule 4). */
export const DOC_RANGES = {
  emailDomains: ["example.com", "example.org", "example.net"],
  /** Top-level names reserved for tests and documentation (RFC 2606). */
  emailTlds: ["invalid", "test", "example", "localhost"],
  /** Phone numbers whose last digits are in the reserved fictional block (555-01xx). */
  phoneTail: /^55501\d\d$/,
  /** IPv4 ranges that are private, reserved or for documentation: [first, last] as 32-bit numbers via `ip4`. */
  ipv4: [
    ["0.0.0.0", "0.255.255.255"],
    ["10.0.0.0", "10.255.255.255"],
    ["100.64.0.0", "100.127.255.255"],
    ["127.0.0.0", "127.255.255.255"],
    ["169.254.0.0", "169.254.255.255"],
    ["172.16.0.0", "172.31.255.255"],
    ["192.0.0.0", "192.0.0.255"],
    ["192.0.2.0", "192.0.2.255"],
    ["192.168.0.0", "192.168.255.255"],
    ["198.18.0.0", "198.19.255.255"],
    ["198.51.100.0", "198.51.100.255"],
    ["203.0.113.0", "203.0.113.255"],
    ["224.0.0.0", "255.255.255.255"],
  ],
};

const ip4 = (s) => s.split(".").reduce((n, p) => n * 256 + Number(p), 0);
const digitsOf = (s) => s.replace(/\D/g, "");

/** Thai national id: 13 digits, the first is 1-8, the last is the check digit of the first twelve. */
export function validThaiId(digits) {
  if (!/^[1-8]\d{12}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(digits[i]) * (13 - i);
  return (11 - (sum % 11)) % 10 === Number(digits[12]);
}

/** Luhn check of a digit string. */
export function validLuhn(digits) {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

/** Runs of digit groups: groups joined by one space or dash, not touching a letter, and not starting after a dash. */
function digitRuns(text) {
  const runs = [];
  let run = [];
  let prevEnd = -1;
  const close = () => {
    if (run.length) runs.push(run);
    run = [];
  };
  for (const m of text.matchAll(/\d+/g)) {
    const s = m.index;
    const e = s + m[0].length;
    const joined = run.length > 0 && s - prevEnd === 1 && (text[prevEnd] === " " || text[prevEnd] === "-");
    if (!joined) close();
    if (/[A-Za-z_]/.test(text[s - 1] ?? "") || /[A-Za-z_]/.test(text[e] ?? "") || (!run.length && text[s - 1] === "-")) {
      close();
      continue;
    }
    run.push({ s, e, len: e - s });
    prevEnd = e;
  }
  close();
  return runs;
}

/** Every stretch of whole digit groups holding between `min` and `max` digits that `shape` accepts, the longest first among those starting at the same place. */
function digitWindows(text, min, max, shape) {
  const found = [];
  for (const run of digitRuns(text)) {
    for (let i = 0; i < run.length; i++) {
      let n = 0;
      const ends = [];
      for (let j = i; j < run.length && n + run[j].len <= max; j++) {
        n += run[j].len;
        if (n >= min && shape(run.slice(i, j + 1))) ends.push(j);
      }
      for (const j of ends.reverse()) found.push({ index: run[i].s, text: text.slice(run[i].s, run[j].e) });
    }
  }
  return found;
}

const inRange = (n, [a, b]) => n >= ip4(a) && n <= ip4(b);

/**
 * The patterns, in priority order (the first to take a stretch of a line keeps it).
 * `ok(value)` says the value is personal data; a value `doc(value)` calls a documentation value never counts.
 */
export const PRIVACY_PATTERNS = [
  {
    kind: "email",
    re: /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g,
    ok: (v) => {
      const at = v.lastIndexOf("@");
      const tld = v.slice(v.lastIndexOf(".") + 1).toLowerCase();
      return /^[A-Za-z]{2,}$/.test(tld) && !EMAIL_NOT_PERSONAL.tlds.includes(tld) && !EMAIL_NOT_PERSONAL.locals.includes(v.slice(0, at));
    },
    doc: (v) => {
      const domain = v.slice(v.lastIndexOf("@") + 1).toLowerCase();
      return DOC_RANGES.emailTlds.includes(domain.slice(domain.lastIndexOf(".") + 1)) || DOC_RANGES.emailDomains.some((d) => domain === d || domain.endsWith(`.${d}`));
    },
  },
  {
    kind: "thai-id",
    find: (text) =>
      digitWindows(text, PRIVACY_LIMITS.thaiIdDigits, PRIVACY_LIMITS.thaiIdDigits, (g) => g.length === 1 || g.map((x) => x.len).join() === PRIVACY_LIMITS.thaiIdGroups.join()),
    ok: (v) => validThaiId(digitsOf(v)),
    doc: () => false,
  },
  {
    kind: "card",
    find: (text) => digitWindows(text, ...PRIVACY_LIMITS.cardDigits, (g) => g.length === 1 || g.every((x) => x.len >= PRIVACY_LIMITS.cardGroupMin)),
    ok: (v) => {
      const d = digitsOf(v);
      return /^[3-6]/.test(d) && validLuhn(d);
    },
    doc: () => false,
  },
  {
    kind: "phone",
    re: /(?<![\w.+])(?:\+\d{1,3}[ .-]?(?:\(\d{1,4}\)[ .-]?)?\d{1,4}(?:[ .-]?\d{2,4}){1,4}|0[2-9]\d[ -]?\d{3}[ -]?\d{3,4}|0[2-9][ -]\d{3}[ -]?\d{4})(?![\w-])/g,
    ok: (v) => {
      const n = digitsOf(v).length;
      return n >= 9 && n <= 15;
    },
    doc: (v) => DOC_RANGES.phoneTail.test(digitsOf(v).slice(-7)),
  },
  {
    kind: "ipv4",
    re: /(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?![\w]|\.\d)/g,
    ok: (v) => v.split(".").every((p) => Number(p) <= 255 && (p === "0" || !p.startsWith("0"))),
    doc: (v) => DOC_RANGES.ipv4.some((r) => inRange(ip4(v), r)),
  },
];

/** A value with the middle hidden: never the whole value. */
export function maskValue(value) {
  const { maskMin, maskHead, maskTail, maskFill } = PRIVACY_LIMITS;
  if (value.length < maskMin) return maskFill;
  return `${value.slice(0, maskHead)}${maskFill}${value.slice(-maskTail)}`;
}

/** A text safe to print: control characters and bidirectional controls become `?`. */
export const printable = (s) => String(s).replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "?");

/** `workflow.privacy.allow` entries as testers: `/regex/` or an exact value. */
export function allowTesters(allow) {
  return (allow ?? []).map((a) => {
    const m = /^\/(.+)\/$/s.exec(a);
    if (m) {
      const re = new RegExp(m[1]);
      return (v) => re.test(v);
    }
    return (v) => v === a;
  });
}

/** Problems of the `workflow.privacy` setting (config check): paths inside the repository, patterns that compile. */
export function privacyProblems(privacy) {
  const problems = [];
  const { maxEntryChars } = PRIVACY_LIMITS;
  const list = (key) => (Array.isArray(privacy?.[key]) ? privacy[key] : []);
  list("skip").forEach((p, i) => {
    const at = `$.workflow.privacy.skip[${i}]`;
    if (typeof p !== "string") return;
    if (!p.trim()) problems.push(`${at}: is empty`);
    else if (p.length > maxEntryChars) problems.push(`${at}: is longer than ${maxEntryChars} characters`);
    else if (p.includes("\\")) problems.push(`${at}: has a backslash — write paths with /`);
    else if (isAbsolute(p) || /^[A-Za-z]:/.test(p) || p.startsWith("/")) problems.push(`${at}: is not inside the repository (absolute path)`);
    else if (p.split("/").includes("..")) problems.push(`${at}: is not inside the repository (.. goes up)`);
  });
  list("allow").forEach((a, i) => {
    const at = `$.workflow.privacy.allow[${i}]`;
    if (typeof a !== "string") return;
    if (!a.trim()) return void problems.push(`${at}: is empty`);
    if (a.length > maxEntryChars) return void problems.push(`${at}: is longer than ${maxEntryChars} characters`);
    const m = /^\/(.+)\/$/s.exec(a);
    if (!m) return;
    try {
      new RegExp(m[1]);
    } catch (e) {
      problems.push(`${at}: is not a regular expression (${e.message})`);
    }
  });
  return problems;
}

/** Findings of one line of text: `{kind, value}` for each personal value that is not allowed. Allowed and documentation values keep their place so no other pattern re-reads them. The whole line is read. */
export function scanLine(line, testers = []) {
  const taken = [];
  const found = [];
  for (const p of PRIVACY_PATTERNS) {
    const candidates = p.find ? p.find(line) : Array.from(line.matchAll(p.re), (m) => ({ index: m.index, text: m[0] }));
    for (const { index: start, text: value } of candidates) {
      const end = start + value.length;
      if (taken.some(([a, b]) => start < b && end > a)) continue;
      if (!p.ok(value)) continue;
      taken.push([start, end]);
      if (p.doc(value) || testers.some((t) => t(value))) continue;
      found.push({ kind: p.kind, value, at: start });
    }
  }
  return found.sort((a, b) => a.at - b.at);
}

// ── image metadata ───────────────────────────────────────────────────────────

function readAt(fd, pos, len) {
  const buf = Buffer.alloc(len);
  const n = readSync(fd, buf, 0, len, pos);
  return n === len ? buf : null;
}

/** EXIF block (starting at the TIFF header) → true when its GPS IFD holds a latitude or longitude tag. */
export function exifHasGps(buf) {
  if (buf.length < 8) return false;
  const le = buf.toString("latin1", 0, 2) === "II";
  if (!le && buf.toString("latin1", 0, 2) !== "MM") return false;
  const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  if (u16(2) !== 42) return false;
  const entries = (ifd) => {
    if (ifd < 8 || ifd + 2 > buf.length) return [];
    const n = Math.min(u16(ifd), 512);
    const list = [];
    for (let i = 0; i < n; i++) {
      const o = ifd + 2 + i * 12;
      if (o + 12 > buf.length) break;
      list.push({ tag: u16(o), value: u32(o + 8) });
    }
    return list;
  };
  const pointer = entries(u32(4)).find((e) => e.tag === 0x8825);
  if (!pointer) return false;
  return entries(pointer.value).some((e) => e.tag === 1 || e.tag === 2 || e.tag === 3 || e.tag === 4);
}

const EXIF_HEAD = Buffer.from("Exif\0\0", "latin1");

/** What an image reader collects: text values, whether GPS tags exist, and the notes of what it did not read. A reader that throws leaves what it read so far in `meta`. */
const newMeta = () => ({ texts: [], gps: false, notes: [] });
const note = (meta, key) => {
  if (!meta.notes.includes(key)) meta.notes.push(key);
};

/** Throws on a file that is not the image it claims to be or is cut off. */
function readPng(fd, size, meta) {
  const sig = readAt(fd, 0, 8);
  if (!sig || !sig.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) throw new Error("not a PNG");
  let pos = 8;
  for (let n = 0; ; n++) {
    if (pos + 12 > size) {
      if (pos < size) throw new Error("cut off");
      return;
    }
    if (n >= PRIVACY_LIMITS.maxChunks) return void note(meta, "chunks");
    const head = readAt(fd, pos, 8);
    if (!head) throw new Error("short chunk");
    const len = head.readUInt32BE(0);
    const type = head.toString("latin1", 4, 8);
    if (pos + 12 + len > size) throw new Error("chunk past the end");
    if (type === "IEND") return;
    if (type === "tEXt" || type === "iTXt" || type === "eXIf") {
      if (len > PRIVACY_LIMITS.maxChunk) note(meta, "chunk");
      else {
        const data = readAt(fd, pos + 8, len);
        if (!data) throw new Error("short chunk");
        if (type === "eXIf") meta.gps = meta.gps || exifHasGps(data);
        else if (type === "tEXt") meta.texts.push(data.toString("latin1"));
        else {
          // iTXt: keyword \0 compressionFlag compressionMethod language \0 translatedKeyword \0 text — a compressed text is not read
          const k = data.indexOf(0);
          const l = k >= 0 ? data.indexOf(0, k + 3) : -1;
          const t = l >= 0 ? data.indexOf(0, l + 1) : -1;
          if (t >= 0 && data[k + 1] === 0) meta.texts.push(data.toString("utf8", 0, k), data.toString("utf8", t + 1));
        }
      }
    }
    pos += 12 + len;
  }
}

function readJpeg(fd, size, meta) {
  const soi = readAt(fd, 0, 2);
  if (!soi || soi[0] !== 0xff || soi[1] !== 0xd8) throw new Error("not a JPEG");
  let pos = 2;
  for (let n = 0; pos + 4 <= size; n++) {
    if (n >= PRIVACY_LIMITS.maxChunks) return void note(meta, "chunks");
    const head = readAt(fd, pos, 4);
    if (!head || head[0] !== 0xff) throw new Error("bad segment");
    const marker = head[1];
    if (marker === 0xd9 || marker === 0xda) return; // end of image · start of scan: metadata comes before
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      pos += 2;
      continue;
    }
    const len = head.readUInt16BE(2);
    if (len < 2 || pos + 2 + len > size) throw new Error("segment past the end");
    if (marker === 0xe1) {
      if (len - 2 > PRIVACY_LIMITS.maxChunk) note(meta, "chunk");
      else {
        const data = readAt(fd, pos + 4, len - 2);
        if (data && data.subarray(0, 6).equals(EXIF_HEAD)) meta.gps = meta.gps || exifHasGps(data.subarray(6));
      }
    }
    pos += 2 + len;
  }
}

function readWebp(fd, size, meta) {
  const head = readAt(fd, 0, 12);
  if (!head || head.toString("latin1", 0, 4) !== "RIFF" || head.toString("latin1", 8, 12) !== "WEBP") throw new Error("not a WebP");
  let pos = 12;
  for (let n = 0; pos + 8 <= size; n++) {
    if (n >= PRIVACY_LIMITS.maxChunks) return void note(meta, "chunks");
    const h = readAt(fd, pos, 8);
    if (!h) throw new Error("short chunk");
    const type = h.toString("latin1", 0, 4);
    const len = h.readUInt32LE(4);
    if (pos + 8 + len > size) throw new Error("chunk past the end");
    if (type === "EXIF" || type === "XMP ") {
      if (len > PRIVACY_LIMITS.maxChunk) note(meta, "chunk");
      else {
        const data = readAt(fd, pos + 8, len);
        if (!data) throw new Error("short chunk");
        if (type === "XMP ") meta.texts.push(data.toString("utf8"));
        else meta.gps = meta.gps || exifHasGps(data.subarray(data.subarray(0, 6).equals(EXIF_HEAD) ? 6 : 0));
      }
    }
    pos += 8 + len + (len % 2);
  }
}

const IMAGE_READERS = { ".png": readPng, ".jpg": readJpeg, ".jpeg": readJpeg, ".webp": readWebp };

/** The lowercase extension of a repository path (with the dot), or "". */
const extOf = (f) => {
  const i = f.lastIndexOf(".");
  return i > f.lastIndexOf("/") ? f.slice(i).toLowerCase() : "";
};

/** Tracked files of the folder (`git ls-files`), or null when git cannot list them. */
export function trackedFiles(root) {
  const r = spawnSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: PRIVACY_LIMITS.maxListBytes });
  if (r.status !== 0 || r.error) return null;
  return r.stdout.split("\0").filter(Boolean).sort();
}

/**
 * Scan the tracked files of `root`.
 * @param {string} root
 * @param {{skip?:string[], allow?:string[]}} privacy `workflow.privacy`
 * @param {string[]} [files] the files to scan (default: the tracked files)
 * @returns {{findings:{file:string,line:number|null,kind:string,masked:string}[], notes:{file:string,note:string,unread:boolean}[], scanned:number, counts:Record<string,number>, unread:number}}
 *   `unread`: files that were not read at all because they could not be opened, read or were too large (the run then exits 1)
 */
export function scanPrivacy(root, privacy = {}, files = trackedFiles(root) ?? []) {
  const skip = (privacy.skip ?? []).map((g) => globToRegExp(toGlob(g)));
  const testers = allowTesters(privacy.allow);
  const findings = [];
  const notes = [];
  const addNote = (file, key, unread = false) => notes.push({ file, note: PRIVACY_NOTES[key], unread });
  let scanned = 0;
  for (const file of files) {
    if (skip.some((re) => re.test(file))) continue;
    const abs = join(root, file);
    let fd;
    try {
      const st = lstatSync(abs);
      if (!st.isFile()) {
        addNote(file, "notPlain");
        continue;
      }
      if (st.size > PRIVACY_LIMITS.maxBytes) {
        addNote(file, "large", true);
        continue;
      }
      fd = openSync(abs, "r");
      const size = fstatSync(fd).size;
      const ext = extOf(file);
      if (IMAGE_EXTENSIONS.includes(ext)) {
        scanned++;
        const meta = newMeta();
        try {
          IMAGE_READERS[ext](fd, size, meta);
        } catch {
          note(meta, "metadata");
        }
        if (meta.gps) findings.push({ file, line: null, kind: GPS_KIND, masked: "(location tags)" });
        for (const text of meta.texts) for (const f of scanLine(text.replace(/[\r\n]+/g, " "), testers)) findings.push({ file, line: null, kind: f.kind, masked: maskValue(f.value) });
        for (const key of meta.notes) addNote(file, key);
        continue;
      }
      const sniff = readAt(fd, 0, Math.min(PRIVACY_LIMITS.sniffBytes, size)) ?? Buffer.alloc(0);
      if (sniff.includes(0)) continue; // binary, not an image
      const whole = Buffer.alloc(size);
      let got = 0;
      while (got < size) {
        const n = readSync(fd, whole, got, size - got, got);
        if (n <= 0) break;
        got += n;
      }
      scanned++;
      whole
        .toString("utf8", 0, got)
        .split(/\r?\n/)
        .forEach((line, i) => {
          for (const f of scanLine(line, testers)) findings.push({ file, line: i + 1, kind: f.kind, masked: maskValue(f.value) });
        });
    } catch {
      addNote(file, "unread", true);
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  }
  const counts = {};
  for (const f of findings) counts[f.kind] = (counts[f.kind] ?? 0) + 1;
  return { findings, notes, scanned, counts, unread: notes.filter((n) => n.unread).length };
}

/** The exit code of a result: 1 with a finding or a file not read, else 0. */
export const privacyExit = (r) => (r.findings.length || r.unread ? 1 : 0);

/** The lines `task:privacy` prints for a result. */
export function privacyLines(r) {
  const lines = r.findings.map((f) => printable(`${f.file}${f.line ? `:${f.line}` : ""} ${f.kind} ${f.masked}`));
  for (const n of r.notes) lines.push(printable(`${n.file}: ${n.note}`));
  const kinds = Object.entries(r.counts).map(([k, n]) => `${n} ${k}`).join(", ");
  const unread = r.unread ? `${r.unread} file(s) not read` : "";
  if (r.findings.length) lines.push(`✗ task:privacy: ${r.findings.length} finding(s) (${kinds})${unread ? ` · ${unread}` : ""} in ${r.scanned} scanned file(s)`);
  else if (r.unread) lines.push(`✗ task:privacy: ${unread} · 0 findings in ${r.scanned} scanned file(s)`);
  else lines.push(`✓ task:privacy: 0 findings in ${r.scanned} scanned file(s)`);
  return lines;
}
