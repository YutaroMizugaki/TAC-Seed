---
name: verify-change
description: Run the smallest local tests for a TAC Seed change. Use after editing contracts, agent, MCP, or dashboard code, before calling the work done.
---

# Verify a change

Run only the suite for files you edited. Do not start unrelated migrations, installs, or formatters on the whole repo.

## Contracts

If `contracts/src`, `contracts/test`, or `contracts/script` changed:

```bash
cd contracts && forge fmt && forge test -vv
```

Do not pass `--broadcast` or `--private-key`.

## Agent / MCP / cloud API

If `agent/` TypeScript changed:

```bash
cd agent && npm run test:v0
```

If types or build output matter:

```bash
cd agent && npm run build
```

## Dashboard

If `dashboard/` changed:

```bash
cd dashboard && npm run lint
```

## Stop

If tests fail, fix the regression you introduced. Do not expand scope to pre-existing failures outside the task unless they block verification.
