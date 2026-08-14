---
name: verify-change
description: Select and run the repository's existing verification commands based on changed paths. Use after editing TAC Seed files, before reporting completion, or when asked to validate a diff affecting Contracts, the monitoring Agent, the Dashboard, Cursor harness files, or CI.
---

# Verify Change

Verify only the affected repository areas without installing tools, changing configuration, or using networked production services.

## Inspect the change

1. Read `git status --short` and the final diff names.
2. Include untracked files in the affected-area decision.
3. Stop if unrelated user changes overlap the task.
4. Stop and report a scope violation if Contracts, Agent, and Dashboard source files changed in one task.

Classify paths as follows:

- Contracts: `contracts/src/**`, `contracts/test/**`, `contracts/script/**`, `contracts/foundry.toml`
- Agent: `agent/src/**`, `agent/package.json`, `agent/package-lock.json`, `agent/tsconfig.json`
- Dashboard: `dashboard/app/**`, `dashboard/lib/**`, `dashboard/package.json`, `dashboard/package-lock.json`, `dashboard/tsconfig.json`, `dashboard/next.config.ts`
- Harness: `AGENTS.md`, `.cursor/**`, `.cursorignore`, `.cursorindexingignore`
- CI: `.github/workflows/**`

## Run existing checks

Run commands from the named working directory. Do not invent missing scripts.

### Contracts

From `contracts/` run, in order:

1. `forge fmt --check`
2. `forge build`
3. `forge test`

`forge test` is the repository's unit, fuzz, and invariant test command. If Foundry is unavailable, report the entire Contracts verification as not run; do not install it without approval.

### Agent

From `agent/` run:

1. `npm run build`
2. `npm run test:v0`

The build performs TypeScript checking. No separate lint script currently exists.

### Dashboard

From `dashboard/` run:

1. `npm run lint`
2. `npm run build`

The lint script performs `tsc --noEmit`. No Dashboard test script currently exists.

### Harness

When Cursor hooks change, run `node .cursor/hooks/security-gate.mjs --self-test` from the repository root. Parse `.cursor/hooks.json` as JSON when it changes.

## Finish

1. Run `git diff --check`.
2. Review the complete final diff and changed-file count.
3. Report passed, failed, and unexecuted checks separately.
4. Never sign, broadcast, deploy, push, merge, or read ignored secret material during verification.
