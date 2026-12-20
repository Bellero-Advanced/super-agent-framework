# Spec — SAF alongside an active LWF plan

## 1. Purpose

Use current SAF in an existing project without surrendering the LWF workflow. This local installation is separate from [full adoption](adopt-rules.md). Each engine remains responsible for its own work.

## 2. Rules

1. From a local SAF source checkout, run `node scripts/lwf-bridge.mjs --dir <project>`. Preview is the default. Accept `--dry-run` for an explicit preview. Only `--apply` writes. Identify the trusted LWF root and show relative destinations and conflicts without running project scripts during installation.
2. Copy the local kit engine alongside LWF. Keep the application root as the Git and SAF project root. Use a distinct SAF plan, spec and evidence namespace, separate lane paths and unambiguous commands. Document any deterministic substitutions in the installed copy. Never run ordinary adoption, repoint scripts, create nested repositories or perform Git mutations during installation.
3. Preserve existing scripts, application files, LWF tools, plans, evidence, mirrors, policies, hooks, approvals and working changes. Keep provider policy files in place. Append clearly marked guidance once or add separate instructions referenced by a small additive block. Never overwrite existing policy text. A second identical install is a no-op.
4. The installed SAF handoff runs the project's legacy handoff script (`.agents/skills/<name>/scripts/handoff.mjs`, rule 7) through Node first in the trusted project and preserves its output and failure status. Show SAF lanes separately. An empty SAF plan cannot conceal an active LWF lane or produce unqualified advice to start new work. Claude, Codex and Gemini instructions identify this entry point, binding local rules, the owning engine, in-progress worktree checks, review holds and approval requirements.
5. Offer read-only local SAF diagnostics and a summary of compatible data. Identify sources, unsupported fields or incompatible inputs explicitly. Keep legacy evidence authoritative in LWF. Never count it as verified SAF work, dispatch LWF cards to SAF or synthesize a pass. Reserve native report writes for the SAF namespace.
6. Provide the standard native SAF workflow for new, non-overlapping work, including planning, verification, independent review, merge and reporting. Use distinct card identities and document checking both plans and lane occupancy before starting work. New cards can touch real project files subject to local policies. Keep release and deployment outside installation.
7. `--legacy-name <name>` names the legacy workflow of the target project. Without it the name is `lwf`. Every path and label that names the legacy workflow comes from this one name:
   - inputs the bridge requires: `.<name>/plan.md` and `.agents/skills/<name>/scripts/handoff.mjs`
   - the paths the installed config protects: `.<name>/**` and `.agents/skills/<name>/**`
   - the label `<NAME>` (the name in upper case). It appears in the policy marker `SAF alongside <NAME>`, the provider guidance, the native guide, the installed handoff and diagnostic texts and the bridge's own messages.

   The installed handoff and diagnostic contain the derived paths and take no option when they run. Paths that do not name the legacy workflow stay fixed: `tools/workflow/`, `docs/plan/STATE.md`, `docs/plan/evidence/` and `.claude/worktrees/`. SAF's own file names stay fixed too: `tools/saf/bin/lwf-status.mjs`, `.saf/lwf-bridge.json` and `scripts/lwf-bridge.mjs`.
8. The name must match `LEGACY_NAME` in `scripts/lwf-bridge.mjs`. It starts with a letter or a digit. After that it holds only letters, digits, `-` and `_`. The pattern also holds the length bound, which is below 200 characters. So the bridge refuses `/`, `\`, `.`, `..`, a space, an empty value and a leading `-`. It checks the name before it reads the target. A bad value exits 1 with `SAF bridge refused: ` and a message that names `--legacy-name` and the allowed characters. A missing value, a repeated `--legacy-name`, an unknown argument or a missing `--dir` exits 1 with the usage line. In each of these cases nothing is written inside or outside the target. No environment variable and no file in the target can set the name.
9. `--dir`, `--legacy-name` and `--dry-run` or `--apply` may come in any order, and each may appear at most once. The argument after `--legacy-name` is always its value, even when it starts with `-`. Every check of rules 1–6 and §4 stays as it is for any valid name. A preview or install without the option produces the same lines and bytes as one with `--legacy-name lwf`. A rerun with another name fails before writing. Missing inputs for that name produce a missing-input diagnostic. With both input sets present the installed handoff conflicts with the new paths.
10. The actual directory entries for the chosen legacy folder and skill must match the requested case exactly, even when the filesystem resolves a differently cased path. Refuse a case mismatch before writing and report the expected spelling.

## 3. Data

The current engine comes from `kit/tools-saf/`. The bridge owns its destination mapping and provider instructions in `scripts/lwf-bridge.mjs`. LWF owns `tools/workflow/`, `docs/plan/`, `.<name>/plan.md` and its handoff script. `<name>` comes from rule 7.

The legacy name is a command-line flag because the person who runs the bridge can see it in the command and in the preview, and it applies to that run only. Two alternatives were rejected:

- An environment variable does not appear in the command. It can stay set in a shell and change a later run against another project. SAF already gives shared settings no environment variable: the lane caps have none.
- A key in the target project's config needs the name before the target is trusted. The bridge would have to parse a file it does not own in order to find the inputs that prove the target is a legacy project. The target also has no SAF config before installation, because the bridge writes `saf.config.json` itself.

## 4. Edge cases and errors

Reject missing or ambiguous targets, missing required LWF inputs, conflicting output files and linked destinations before writing. Return a nonzero status with a recovery hint. Preserve unrelated edits, including local changes to previously installed files. Explain how to inspect and undo only the additions without resetting a worktree. An unavailable diagnostic is distinct from a clean result.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| LWF-AC-01 | A temporary LWF Git project with dirty application and policy files and active evidence | Preview, apply and apply again | Preview makes no changes. Current SAF runs locally. LWF inputs and edits survive and the repeat produces no diff. | integration |
| LWF-AC-02 | A fixture LWF script emitting a unique lane and review status, then a failure | Run the installed SAF handoff and inspect all provider instructions | The script actually runs first, shows the lane with empty SAF state and propagates failure. The original policies still bind. | integration |
| LWF-AC-03 | Compatible summary fields and an unsupported legacy record | Run the documented diagnostics | Output distinguishes available facts from unsupported inputs and SAF verification. The project tree is unchanged. | integration |
| LWF-AC-04 | A new native card in the installed project beside legacy evidence | Start it, change a fixture application file, verify, produce the review diff and generate a SAF report | Real SAF evidence, diff and report identify the new work. The legacy plan, evidence and scripts retain their original bytes. | integration |
| LWF-AC-05 | A target without LWF, a conflicting destination or a linked output directory | Request application | The bridge refuses each unsafe target before writing to the project or outside it. | integration |
| LWF-AC-06 | A fixture legacy Git project laid out under the made-up name `acme`: `.acme/plan.md` and `.agents/skills/acme/scripts/handoff.mjs`, with no `.lwf/` | Preview without the option. Then preview and apply with `--legacy-name acme`, run the installed handoff and diagnostic, and apply again | Without the option the bridge exits 1, names `.lwf/plan.md` and changes nothing. With the option it lists the SAF files and applies. The handoff runs the acme script first and keeps its exit status. The policy files carry `SAF alongside ACME`. `saf.config.json` protects `.acme/**` and `.agents/skills/acme/**` but not `.lwf/**`. The diagnostic says `ACME remains authoritative`. The acme inputs keep their bytes, and the second apply reports no changes. | integration |
| LWF-AC-07 | A complete default fixture | Run `--dry-run` and `--apply`, each with `--legacy-name` set to `../acme`, `acme/x`, `acme\x`, `..`, `.acme`, `-acme`, `acme x`, `acme.x`, an empty string and a name of 200 letters. Then run with `--legacy-name` and no value, and with `--legacy-name lwf` twice | Each bad value exits 1 with `SAF bridge refused:`, and the message names `--legacy-name` and the allowed characters. The missing value and the repeated flag exit 1 with the usage line. The project tree is unchanged after every run, and no entry named `acme` appears in the folder that holds the project. | integration |
| LWF-AC-08 | A complete default fixture | Preview without the option and with `--legacy-name lwf`. Apply with `--legacy-name lwf`, then apply again without the option, with the arguments in another order (`--apply --dir <project>`) | The two previews list the same changes. The second apply reports no changes and leaves the tree unchanged. The policy files carry `SAF alongside LWF`. LWF-AC-01 to LWF-AC-05 pass without changes to their assertions. | integration |
| LWF-AC-09 | a private fixture with `.acme` and skill `acme` | preview and apply with `ACME`, also vary just the skill folder case | reject the mismatched spelling and leave the tree unchanged on any filesystem | integration |
| LWF-AC-10 | installed `acme` alongside a second name, initially without its inputs | rerun with that name before and after supplying its inputs | first report missing input, then a conflict, preserving all input and installed bytes each time | integration |

Each case needs the new installer. Existing full adoption can move files and supplies no independent plan namespace.

LWF-AC-09 already rejects missing paths on case-sensitive hosts. Exercise the spelling check independently of host lookup. LWF-AC-10 guards the existing order of checks and corrects the previous wording of rule 9.

## 6. Out of scope

Conversion of historical cards, automatic cross-engine scheduling, activating or approving milestones, changes to the published installer, network operations, real project rollout and the separate project demonstration.
