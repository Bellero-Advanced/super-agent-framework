# Spec — SAF alongside an active LWF plan

## 1. Purpose

Use current SAF in an existing project without surrendering the LWF workflow. This local installation is separate from [full adoption](adopt-rules.md). Each engine remains responsible for its own work.

## 2. Rules

1. From a local SAF source checkout, run `node scripts/lwf-bridge.mjs --dir <project>`. Preview is the default. Accept `--dry-run` for an explicit preview. Only `--apply` writes. Identify the trusted LWF root and show relative destinations and conflicts without running project scripts during installation.
2. Copy the local kit engine alongside LWF. Keep the application root as the Git and SAF project root. Use a distinct SAF plan, spec and evidence namespace, separate lane paths and unambiguous commands. Document any deterministic substitutions in the installed copy. Never run ordinary adoption, repoint scripts, create nested repositories or perform Git mutations during installation.
3. Preserve existing scripts, application files, LWF tools, plans, evidence, mirrors, policies, hooks, approvals and working changes. Keep provider policy files in place. Append clearly marked guidance once or add separate instructions referenced by a small additive block. Never overwrite existing policy text. A second identical install is a no-op.
4. The installed SAF handoff runs the project's `.agents/skills/lwf/scripts/handoff.mjs` through Node first in the trusted project and preserves its output and failure status. Show SAF lanes separately. An empty SAF plan cannot conceal an active LWF lane or produce unqualified advice to start new work. Claude, Codex and Gemini instructions identify this entry point, binding local rules, the owning engine, in-progress worktree checks, review holds and approval requirements.
5. Offer read-only local SAF diagnostics and a summary of compatible data. Identify sources, unsupported fields or incompatible inputs explicitly. Keep legacy evidence authoritative in LWF. Never count it as verified SAF work, dispatch LWF cards to SAF or synthesize a pass. Reserve native report writes for the SAF namespace.
6. Provide the standard native SAF workflow for new, non-overlapping work, including planning, verification, independent review, merge and reporting. Use distinct card identities and document checking both plans and lane occupancy before starting work. New cards can touch real project files subject to local policies. Keep release and deployment outside installation.

## 3. Data

The current engine comes from `kit/tools-saf/`. The bridge owns its destination mapping and provider instructions in `scripts/lwf-bridge.mjs`. LWF owns `tools/workflow/`, `docs/plan/`, `.lwf/plan.md` and its handoff script.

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

Each case needs the new installer. Existing full adoption can move files and supplies no independent plan namespace.

## 6. Out of scope

Conversion of historical cards, automatic cross-engine scheduling, activating or approving milestones, changes to the published installer, network operations, real project rollout and the separate project demonstration.
