// Supervisor for one release check (run as a script by release.mjs, never imported by it).
// Usage: node checkrun.mjs <command> <timeoutMs>
// Runs the command through the shell in its own process group (POSIX) or hidden window (Windows), passes its output
// through, exits with its code. The supervisor owns three exit codes (CHECK_EXIT): the check ran out of time, or the
// supervisor was interrupted (SIGINT) or terminated (SIGTERM, SIGHUP) and stopped the check's whole group. A check
// that exits with one of those codes itself is reported as exit 1, so the code cannot be faked by the check; the
// timeout marker line on stderr is only for people reading the output.
import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { IS_WINDOWS, RUN_LIMITS, killTree } from "./run.mjs";

const CHECK_TIMEOUT_MARKER = "saf-check-timeout";
export const CHECK_EXIT = { timeout: 124, SIGINT: 130, SIGTERM: 143, SIGHUP: 143 }; // release.mjs RELEASE.timeoutExit / interruptExits read the same numbers (a test keeps them equal)
const RESERVED = new Set(Object.values(CHECK_EXIT));
const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"];

/** The default doors to the outside world; a test passes fakes. */
const REAL = { spawn, killTree, exit: (c) => process.exit(c), err: (t) => process.stderr.write(t), on: (sig, fn) => process.on(sig, fn), setTimeout, clearTimeout, windows: IS_WINDOWS, graceMs: RUN_LIMITS.killGraceMs };

/** Run `command` under supervision. Ends by calling `io.exit(code)` once. */
export function supervise(command, timeoutMs, io = {}) {
  const x = { ...REAL, ...io };
  let child = null; // set right after the handlers below: a handler only ever runs after spawn has returned
  let timedOut = false;
  let stopCode = 0; // 130 / 143 once a stop signal arrived
  let timer = null;
  let ended = false;
  const end = (code) => {
    if (ended) return;
    ended = true;
    x.clearTimeout(timer);
    x.exit(code);
  };
  if (!x.windows) {
    // installed before the check starts: a signal sent by the check itself, or just after it started, must never meet the default action
    for (const sig of SIGNALS) {
      x.on(sig, () => {
        if (stopCode || ended) return;
        stopCode = CHECK_EXIT[sig];
        x.killTree(child, "SIGTERM");
        x.setTimeout(finishStopped, x.graceMs)?.unref?.(); // the group is killed for good after the grace time
      });
    }
  }
  child = x.spawn(command, { shell: true, detached: !x.windows, windowsHide: true, stdio: ["ignore", "inherit", "inherit"] });
  const exited = () => (child.exitCode ?? null) !== null || (child.signalCode ?? null) !== null; // the child is already gone: its own exit code stands
  const finishTimedOut = () => {
    if (!x.windows) x.killTree(child, "SIGKILL"); // anything in the group that ignored SIGTERM
    x.err(`${CHECK_TIMEOUT_MARKER}\n`);
    end(CHECK_EXIT.timeout);
  };
  const finishStopped = () => {
    if (!x.windows) x.killTree(child, "SIGKILL");
    end(stopCode);
  };

  if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
    timer = x.setTimeout(() => {
      if (exited() || ended) return; // the check finished first (even with exit 0 at this very moment): not a timeout
      timedOut = true;
      x.killTree(child, "SIGTERM"); // Windows: taskkill /T /F, the whole tree at once
      if (x.windows) finishTimedOut();
      else x.setTimeout(finishTimedOut, x.graceMs)?.unref?.(); // a shell that outlives SIGTERM is not waited for longer
    }, timeoutMs);
  }
  child.on("error", (e) => {
    x.clearTimeout(timer);
    x.err(`${e.message}\n`);
    end(127);
  });
  child.on("close", (code) => {
    if (stopCode) return finishStopped();
    if (timedOut) return finishTimedOut();
    const own = code ?? 1;
    end(RESERVED.has(own) ? 1 : own); // the check's own 124 / 130 / 143 is a plain failure
  });
  return child;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const [command, timeoutArg] = process.argv.slice(2);
  supervise(command, Number(timeoutArg));
}
