# Repository Agent Policy

## Scope

- Change only files required by the approved task.
- Do not perform unrelated refactors, repository-wide formatting, or dependency upgrades.
- Stop when requirements are ambiguous or the requested scope must expand.
- Preserve unrelated and pre-existing uncommitted changes.
- Do not modify Contracts, Agent, and Dashboard source code in the same task.

## Safety invariants

- Never read, print, copy, or request private keys, seed phrases, `.env*`, or keystores.
- Never sign transactions or messages.
- Never send funds, broadcast transactions, or deploy contracts or services.
- Cloud and MCP access is read-only unless a separately approved task explicitly says otherwise.
- Never grant signing permission to the API, MCP, Dashboard, or monitoring identities.
- Never weaken wallet, chain, contract, amount, Role, approval, pause, or Timelock checks.
- Never overwrite or discard user changes or rewrite Git history.

## Stop conditions

- Stop if secrets or signing authority would be required.
- Stop if a wallet, chain ID, contract address, signer, Role, or policy check does not match.
- Stop before any external write, push, merge, deploy, signing, or broadcast operation.
- Stop if a public API, database schema, fund path, Role, or Timelock must change.
- Stop if the change exceeds its approved file or line budget.
- Stop if the same verification failure occurs twice.
- Stop if required verification cannot be run or its failure is unrelated to the task.

## Completion

- Review the final diff and confirm that only approved files changed.
- Run verification appropriate to the changed area before reporting completion.
- Report checks not run and the reason; do not claim unexecuted checks passed.

## Canonical references

- Repository overview: `README.md`
- Runtime and HSM boundaries: `agent/TAC_SEED_V0.md`
- Base treasury policy: `agent/BASE_TREASURY.md`
- MCP boundary: `agent/MCP.md`
- Cloud IAM and deployment boundary: `deploy/gcp/README.md`
- Recovery procedure: `deploy/gcp/DISASTER_RECOVERY.md`
- Contract behavior: `contracts/src/`
- Runtime configuration shape: `.env.example`

Do not duplicate addresses, allocation values, command inventories, or design details here.
