# Agent harness

This file is the always-on contract for agents. Keep it short. Do not copy living docs into this file.

Canonical facts live in code and:

- Phase 0 treasury: `agent/BASE_TREASURY.md`
- MCP surface: `agent/MCP.md`
- Fund accounting / roles: `README.md`
- Cloud cost ceiling: `COST_REPORT.md`

## Do not expand the job

- Change only files required for the requested task.
- Do not refactor, rename, restyle, or “improve nearby” code.
- Do not add features, DeFi, BTC, new chains, new MCP tools, or new cloud services unless the user asked.
- If the request is ambiguous, choose the smallest reversible change. Do not invent a product roadmap.
- Stop after verification. Do not keep iterating for polish.

## Money, keys, and production

- Do not sign, broadcast, deploy, swap, deposit, withdraw, redeem, or move funds.
- Do not add signer, keystore, seed, KMS, or wallet-password usage to Cloud Run, Vercel, MCP, or the dashboard.
- Do not put secrets in source, logs, commits, or chat.
- Do not edit `contracts/lib/`.
- Default treasury mode is Base + USDC, read-only. Do not switch the default to `legacy-jpyc`.

## Tokens

- Read the smallest relevant file. Do not dump vendor trees, lockfiles, or generated output into context.
- Prefer grep/path reads over whole-directory listing of `contracts/lib/`, `node_modules/`, or `dashboard/.next/`.
- Do not paste file contents into new markdown. Link the path instead.
- Load skills only when the workflow matches. Do not load `docs/CURSOR_HARNESS.md` unless the user asked about the harness itself.

## Cursor Cloud specific instructions

- Treat this VM as untrusted for funds: no `--broadcast`, no `--private-key`, no `cast send`.
- Verify with local tests for the area you touched. See the `verify-change` skill.
- Do not run cloud deploys or change live GCP/Vercel configuration from an agent session unless the user explicitly asked.
