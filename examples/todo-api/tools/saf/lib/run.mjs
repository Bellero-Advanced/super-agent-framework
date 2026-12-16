import { spawn, spawnSync } from "node:child_process";

/**
 * Runs one shell line, keeps exit code · duration · output tail (for card criteria, gates, merge checks).
 * Output is passed through `redactSecrets` before it is stored or printed.
 */

export const RUN_LIMITS = { tailPass: 20, tailFail: 60, failuresKept: 3, culpritTail: 20, killGraceMs: 5000, keepBytes: 64 * 1024 };

/** Spec verify-evidence rules 7-8: a card's `keep:` patterns — how many, how long, how many lines are kept, how long a kept line, how much of a line is matched. */
export const KEEP_LIMITS = { patterns: 8, patternChars: 200, lines: 40, lineChars: 300, matchChars: 4000 };

/**
 * Spec fix-rounds rule 5, data: how long `workflow.cleanup` may run, how many times it is tried for one interrupted run
 * (the interrupt itself, then the next verify), the exit code of each interrupt signal (128 + its number) and the marker's file name.
 */
export const FIX_ROUNDS = { cleanupTimeoutMs: 2 * 60 * 1000, cleanupTries: 2, signals: { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 }, marker: "interrupted-verify.json" };

const SECRET_ENV_NAME = /TOKEN|SECRET|PASSWORD|PASSWD|KEY|WEBHOOK|CREDENTIAL|^DATABASE_URL|_DSN$/i;
const MIN_SECRET = 8;

const PATTERNS = [
  [/\b(?:postgres(?:ql)?|rediss?|mysql|mariadb|mongodb(?:\+srv)?|amqps?):\/\/\S+/gi, "<db-url>"],
  [/https?:\/\/(?:[\w-]+\.)*discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\S+/gi, "<webhook>"],
  [/https:\/\/hooks\.slack\.com\/\S+/gi, "<webhook>"],
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/?#@]*:[^\s/?#@]*@/gi, "$1<userinfo>@"],
  [/\b(Bearer\s+)[^\s'"<>]+/gi, "$1<token>"],
  [/\b(authorization\s*[:=]\s*)\S.*$/gim, "$1<authorization>"],
  [/([?&](?:key|token|access_token|api_key|apikey|secret|password)=)[^&\s#]+/gi, "$1<redacted>"],
  [/(?<![\w-])([\w-]*(?:TOKEN|SECRET|PASSWORD|API_KEY|APIKEY)[\w-]*\s*[=:]\s*)(?!<)("[^"]*"|'[^']*'|\S+)/gi, "$1<redacted>"],
];

/** Remove secret values: values of secret-looking env vars first (longest first), then shape patterns. */
export function redactSecrets(text, env = process.env) {
  let out = text;
  const values = [];
  for (const [name, value] of Object.entries(env)) {
    if (!value || !SECRET_ENV_NAME.test(name)) continue;
    for (const v of [value, ...(value.includes("\n") ? value.split(/\r?\n/).map((l) => l.trim()) : [])]) if (v.length >= MIN_SECRET) values.push([name, v]);
  }
  values.sort((a, b) => b[1].length - a[1].length);
  for (const [name, v] of values) out = out.split(v).join(`<$${name}>`);
  for (const [re, to] of PATTERNS) out = out.replace(re, to);
  return out;
}

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;?]*[A-Za-z]|\u001b\][^\u0007]*\u0007/g;

export function tailOf(text, lines) {
  return text
    .replace(ANSI, "")
    .replace(/\r(?!\n)/g, "\n")
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim() !== "")
    .slice(-lines);
}

export const IS_WINDOWS = process.platform === "win32";

let bashPath;
/** POSIX: bash when present (card commands are usually written for it), else the default shell. Windows: cmd.exe. */
function shell() {
  if (IS_WINDOWS) return null;
  if (bashPath === undefined) {
    const r = spawnSync("bash", ["-c", "exit 0"], { stdio: "ignore" });
    bashPath = r.status === 0 ? "bash" : null;
  }
  return bashPath;
}

/** Stop a command and everything it started: the process group on POSIX, the process tree on Windows. */
export function killTree(child, signal) {
  if (!child.pid) return;
  try {
    if (IS_WINDOWS) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    else process.kill(-child.pid, signal);
  } catch {
    try {
      child.kill(signal);
    } catch {
      // already gone
    }
  }
}

/** Quote one argument for cmd.exe (used when a .cmd shim such as npm or claude must run through the shell on Windows). */
export const quoteWindowsArg = (a) => (/^[\w@%+=:,./\\-]+$/.test(a) ? a : `"${a.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1")}"`);

/** The commands this process started with `taskRunner` that are still running (the ones an interrupt stops — never a process this run did not start). */
const running = new Set();
let interrupted = false;

/**
 * Rule 5: stop every command this process started (its own process group on POSIX, its process tree on Windows), wait until
 * they are gone, and from now on start none. The commands that were running never report back: the process exits next.
 */
export function stopRunning() {
  interrupted = true;
  const gone = Promise.all([...running].map((r) => r.stop()));
  const bound = new Promise((done) => setTimeout(done, RUN_LIMITS.killGraceMs + 2000).unref());
  return Promise.race([gone, bound]);
}

/** Reads output as it arrives, line by line: `each` gets every non-empty line, without colour codes and redacted (a line longer than `RUN_LIMITS.keepBytes` is cut). */
function lineStream(env, each) {
  let rest = "";
  const line = (raw) => {
    const text = tailOf(raw, 1)[0];
    if (text !== undefined) each(redactSecrets(text, env));
  };
  return {
    add(chunk) {
      const parts = (rest + chunk).replace(/\r(?!\n)/g, "\n").split("\n");
      rest = parts.pop().slice(-RUN_LIMITS.keepBytes);
      for (const p of parts) line(p);
    },
    end() {
      line(rest);
      rest = "";
    },
  };
}

/** The patterns that compile (the plan and the config check already report one that does not). */
const compiled = (patterns) =>
  patterns.flatMap((p) => {
    try {
      return [[p, new RegExp(p)]];
    } catch {
      return [];
    }
  });

/** Keeps the redacted lines that match a pattern (the whole output, not only the tail). */
function lineKeeper(patterns, env) {
  const res = compiled(patterns).map(([, re]) => re);
  const kept = [];
  let dropped = 0;
  const stream = lineStream(env, (clean) => {
    if (!res.some((re) => re.test(clean.slice(0, KEEP_LIMITS.matchChars)))) return;
    if (kept.length < KEEP_LIMITS.lines) kept.push(clean.slice(0, KEEP_LIMITS.lineChars));
    else dropped += 1;
  });
  return {
    add: stream.add,
    result() {
      stream.end();
      return { kept, ...(dropped ? { keptDropped: dropped } : {}) };
    },
  };
}

/** Rule 6 of fix-rounds: the first pattern (in output order) that any line of the whole output matches, or null. */
function lineFinder(patterns, env) {
  const res = compiled(patterns);
  let found = null;
  const stream = lineStream(env, (clean) => {
    if (found === null) found = res.find(([, re]) => re.test(clean.slice(0, KEEP_LIMITS.matchChars)))?.[0] ?? null;
  });
  return {
    add: stream.add,
    result() {
      stream.end();
      return found;
    },
  };
}

/**
 * @param {string} root working directory
 * @param {{onOutput?:(s:string)=>void, timeoutMs?:number, env?:object}} opts
 * `o.keep` (a card's `keep:` patterns) also keeps every output line that matches one, read from the whole output:
 * the result then has `kept` (at most `KEEP_LIMITS.lines`, redacted, cut) and, over the limit, `keptDropped`.
 * `o.keepDefault` (`workflow.keepDefault`) is added to `o.keep`; a record has `kept` when the card gave `keep` patterns or a default pattern matched.
 * `o.infra` (`workflow.infraErrors`) is matched against every line of the output; the record of a failed command then has `infra: <first matching pattern>`.
 * `opts.exempt` (the cleanup command) is neither stopped by `stopRunning` nor held back by it.
 * @returns {(cmd:string, o?:{signal?:AbortSignal, keep?:string[], keepDefault?:string[], infra?:string[]})=>Promise<{cmd:string,exit:number,ms:number,tail:string[],kept?:string[],keptDropped?:number}>}
 */
export function taskRunner(root, opts = {}) {
  return (cmd, o = {}) =>
    new Promise((resolve) => {
      if (interrupted && !opts.exempt) return; // the process is exiting: this command never starts and never reports
      const started = Date.now();
      const env = { ...process.env, ...(opts.env ?? {}) };
      const sh = shell();
      const child = sh
        ? spawn(sh, ["-c", cmd], { cwd: root, env, detached: true, stdio: ["ignore", "pipe", "pipe"] })
        : spawn(cmd, { cwd: root, env, shell: true, detached: !IS_WINDOWS, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
      let buf = "";
      const keepAll = [...(o.keepDefault ?? []), ...(o.keep ?? [])];
      const keeper = keepAll.length ? lineKeeper(keepAll, env) : null;
      const finder = o.infra?.length ? lineFinder(o.infra, env) : null;
      const onData = (d) => {
        const s = d.toString();
        opts.onOutput?.(redactSecrets(s, env));
        keeper?.add(s);
        finder?.add(s);
        buf += s;
        if (buf.length > RUN_LIMITS.keepBytes * 2) buf = buf.slice(-RUN_LIMITS.keepBytes);
      };
      child.stdout.on("data", onData);
      child.stderr.on("data", onData);
      let killedFor = null;
      const kill = (why) => {
        if (killedFor) return;
        killedFor = why;
        killTree(child, "SIGTERM");
        if (!IS_WINDOWS) setTimeout(() => killTree(child, "SIGKILL"), RUN_LIMITS.killGraceMs).unref();
      };
      const timer = setTimeout(() => kill("timeout"), opts.timeoutMs ?? 30 * 60 * 1000);
      timer.unref();
      o.signal?.addEventListener("abort", () => kill("aborted"), { once: true });
      let closed = null;
      const entry = opts.exempt
        ? null
        : {
            stop: () =>
              new Promise((done) => {
                closed = done;
                kill("interrupted");
              }),
          };
      if (entry) running.add(entry);
      const finish = (code) => {
        clearTimeout(timer);
        if (entry) running.delete(entry);
        closed?.();
        if (killedFor === "interrupted") return; // the verify is being interrupted: nothing is reported
        const exit = killedFor === "timeout" ? 124 : killedFor === "aborted" ? 130 : code ?? 1;
        const tail = tailOf(redactSecrets(buf.slice(-RUN_LIMITS.keepBytes), env), exit === 0 ? RUN_LIMITS.tailPass : RUN_LIMITS.tailFail);
        if (killedFor === "timeout") tail.push(`<stopped: exceeded ${(opts.timeoutMs ?? 0) / 1000}s>`);
        const kept = keeper ? keeper.result() : null;
        const infra = finder?.result();
        resolve({ cmd, exit, ms: Date.now() - started, tail, ...(kept && (o.keep?.length || kept.kept.length) ? kept : {}), ...(infra && exit !== 0 ? { infra } : {}) });
      };
      child.on("error", (e) => {
        buf += `\n${e.message}`;
        finish(127);
      });
      child.on("close", (code) => finish(code));
    });
}
