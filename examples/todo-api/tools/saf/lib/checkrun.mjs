// Supervisor for one release check (run as a script by release.mjs, never imported by it).
// Usage: node checkrun.mjs <command> <timeoutMs>
// Runs the command through the shell in its own process group (POSIX) or hidden window (Windows), passes its output
// through, exits with its code. On timeout it stops the whole tree (killTree), prints CHECK_TIMEOUT_MARKER on stderr and exits non-zero.
import { spawn } from "node:child_process";
import { IS_WINDOWS, RUN_LIMITS, killTree } from "./run.mjs";

export const CHECK_TIMEOUT_MARKER = "saf-check-timeout";

const [command, timeoutArg] = process.argv.slice(2);
const timeoutMs = Number(timeoutArg);

const child = spawn(command, { shell: true, detached: !IS_WINDOWS, windowsHide: true, stdio: ["ignore", "inherit", "inherit"] });
let timedOut = false;
let timer = null;
const finishTimedOut = () => {
  if (!IS_WINDOWS) killTree(child, "SIGKILL"); // anything in the group that ignored SIGTERM
  process.stderr.write(`${CHECK_TIMEOUT_MARKER}\n`);
  process.exit(1);
};

if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
  timer = setTimeout(() => {
    timedOut = true;
    killTree(child, "SIGTERM"); // Windows: taskkill /T /F, the whole tree at once
    if (IS_WINDOWS) finishTimedOut();
    else setTimeout(finishTimedOut, RUN_LIMITS.killGraceMs).unref(); // a shell that outlives SIGTERM is not waited for longer
  }, timeoutMs);
}
child.on("error", (e) => {
  clearTimeout(timer);
  process.stderr.write(`${e.message}\n`);
  process.exit(127);
});
child.on("close", (code) => {
  if (timedOut) return finishTimedOut();
  clearTimeout(timer);
  process.exit(code ?? 1);
});
