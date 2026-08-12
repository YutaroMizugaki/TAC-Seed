# TAC Seed HSM disaster recovery

Store this document without credentials. Record only public resource identifiers.

## Recovery record

- GCP project: `tac-seed`
- KMS location: `us-central1`
- Key ring: `tac-seed`
- Crypto key: `ethereum-signer`
- Pinned key version: `1` (replace only after actual creation and verification)
- Executor service account: `tac-seed-executor@tac-seed.iam.gserviceaccount.com`
- Read-only API service account: `tac-seed-runtime@tac-seed.iam.gserviceaccount.com` (must not have KMS sign)
- Ethereum chain ID: `1`
- JPYC: `0xE7C3D8C9a439feDe00D2600032D5dB0Be71C3c29`
- Vault: `0x7a6E3635694952dC00F6bA4d4AD1a7B892028789`
- Strategy: `0x6F6046e59501E484152d46045bA5eECf1Cab8935`
- Vault implementation: `0xd8063123BBA3B480569244AE66BFE72B6c84b00d`

## Recovery procedure

1. Set execution to `disabled` and remove executor triggers.
2. Confirm the pinned key version is `ENABLED`; never substitute `latest`.
3. Inspect the KMS IAM policy. Only the executor identity may have `roles/cloudkms.signerVerifier`.
4. Retrieve the public key and run `npm run wallet:address`; compare it with the recorded public wallet address.
5. Run `verify-vault`; any chain, token metadata, bytecode hash, implementation, queue, or shutdown mismatch keeps execution paused.
6. Confirm Firestore pause state and execution audit records are readable.
7. Deploy with `EXECUTION_MODE=dry-run`, run policy and simulation checks, then review audit output.
8. Enabling `execute` requires a separate human approval and a fresh small-value runbook. It is not part of recovery.

The HSM private key is non-exportable. Recovery means restoring IAM and service configuration around the same key version, not copying private key material. Never store credentials, tokens, passwords, private keys, seed phrases, or exported browser sessions here.
