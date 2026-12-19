# Native Codex integration

## Rules

1. When Codex is requested, generate project role TOML from installed Claude role names, source path and effort. Map Opus to gpt-6.3-astra and Sonnet to gpt-6.2-sol. Retain one source of duties, path rules and skills. Preserve user files and support rerunning after setup. Leave default Claude-only installs unchanged.
2. Supply Codex SessionStart and Stop adapters to the SAF hooks. Stop guidance stays advisory. For PreToolUse pass Bash to pre-bash and check every path including move targets from apply_patch through pre-edit. Preserve denials. Do not change trust or permissions.
3. Generate the same integration for this repository. Document the setup and trust steps and limits.

## Acceptance scenarios

| ID | Given | When | Then | Test |
|---|---|---|---|---|
| NATIVE-AC-01 | both providers with generated roles | install then refresh | project agents and skill references exist, local edits survive | unit |
| NATIVE-AC-02 | a patch spanning files and moves | pre-tool check | every target checked and a refusal stops the tool | unit |
| NATIVE-AC-03 | project with SAF | start, stop and Bash | existing hooks receive compatible events | unit |
