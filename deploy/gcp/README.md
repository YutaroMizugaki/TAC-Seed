# TAC Seed Google Cloud deployment

The existing `tac-seed-api` deployment remains read-only and intentionally has no wallet signer, keystore, password, private key, KMS signing permission, deposit endpoint, or withdrawal endpoint. HSM execution must use a separate `tac-seed-executor` service account and service. Never grant the API, MCP, Vercel, or Scheduler service account KMS signing permission.

## Fixed-cost design

- Region: `us-central1` to use the reference free-tier pricing and co-locate Cloud Run, Firestore, and Artifact Registry.
- Cloud Run: request-based billing, `min=0`, `max=1`, 1 CPU, 512 MiB, concurrency 10.
- Scheduler: one hourly job.
- Firestore: the single `(default)` Standard database. Do not enable PITR, backups, TTL, or a named database.
- Artifact Registry: one Docker repository with cleanup policy; keep total stored images below 0.5 GiB.
- Secret Manager: one non-wallet read API token. Scheduler uses Google OIDC, not a stored shared secret.
- Vercel: Hobby, personal/non-commercial dashboard, server-side read token only.

任意のBase履歴Indexerを使う場合、tokenは取引履歴の読み取り専用scopeに限定し、Secret Managerへ別secretとして保存します。Indexer URLへcredentialを埋め込まず、初期値は`TAC_BASE_INDEXER_MODE=shadow`とします。Indexer未設定・障害時もportfolio snapshotは継続し、receipt未検証のgas値は台帳へ書きません。rollbackはmodeを`disabled`へ戻すだけで、手動台帳と読み取りAPIは維持されます。

Use a dedicated GCP project for TAC Seed. The Firestore Admin SDK uses IAM rather than Firestore Security Rules, so project isolation and the runtime's single `roles/datastore.user` grant are the practical V0 boundary.

## Required human values

```bash
export GCP_PROJECT_ID=your-project-id
export GCP_BILLING_ACCOUNT=000000-000000-000000
export TAC_WALLET_ADDRESS=0x...
export TAC_BASE_WALLET_ADDRESS=0x...
export TAC_MONITORED_WALLETS="operational=0x...,legacy=0x..."
export TAC_READ_API_TOKEN=$(openssl rand -hex 32)
```

Do not put a private key, keystore JSON, or keystore password in these values.

## One-time GCP setup

The operator performing deployment may have Cloud Run, Cloud Build, Artifact Registry, Logging/Monitoring read, and Resource Manager read access. It must not have wallet secret read, KMS signing, or Ethereum transaction signing permissions.

```bash
gcloud config set project "$GCP_PROJECT_ID"
gcloud services enable run.googleapis.com firestore.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com cloudscheduler.googleapis.com secretmanager.googleapis.com

gcloud firestore databases create --database='(default)' --location=us-central1 --type=firestore-native
gcloud artifacts repositories create tac-seed --repository-format=docker --location=us-central1

gcloud iam service-accounts create tac-seed-runtime --display-name='TAC Seed read-only runtime'
gcloud projects add-iam-policy-binding "$GCP_PROJECT_ID" --member="serviceAccount:tac-seed-runtime@$GCP_PROJECT_ID.iam.gserviceaccount.com" --role=roles/datastore.user

gcloud iam service-accounts create tac-seed-scheduler --display-name='TAC Seed hourly scheduler'

printf '%s' "$TAC_READ_API_TOKEN" | gcloud secrets create tac-seed-read-api-token --data-file=-
gcloud secrets add-iam-policy-binding tac-seed-read-api-token --member="serviceAccount:tac-seed-runtime@$GCP_PROJECT_ID.iam.gserviceaccount.com" --role=roles/secretmanager.secretAccessor
```

If the default Firestore database or service accounts already exist, inspect and reuse them instead of creating duplicates.

## Build and deploy

```bash
export IMAGE="us-central1-docker.pkg.dev/$GCP_PROJECT_ID/tac-seed/api:$(git rev-parse --short HEAD)"
gcloud builds submit --config=cloudbuild.yaml --substitutions="_IMAGE=$IMAGE" .

gcloud run deploy tac-seed-api \
  --image="$IMAGE" \
  --region=us-central1 \
  --service-account="tac-seed-runtime@$GCP_PROJECT_ID.iam.gserviceaccount.com" \
  --allow-unauthenticated \
  --execution-environment=gen2 \
  --cpu=1 --memory=512Mi --concurrency=10 \
  --min=0 --max=1 --timeout=60 \
  --no-cpu-boost \
  --set-env-vars="TAC_TREASURY_MODE=base-usdc,TAC_BASE_RPC_URL=https://mainnet.base.org,TAC_BASE_WALLET_ADDRESS=$TAC_BASE_WALLET_ADDRESS,TAC_STORE_MODE=firestore,TAC_AUTO_DEPOSIT_ENABLED=false,TAC_CHAIN_ID=1,TAC_WALLET_ADDRESS=$TAC_WALLET_ADDRESS,TAC_MONITORED_WALLETS=$TAC_MONITORED_WALLETS,GOOGLE_CLOUD_PROJECT=$GCP_PROJECT_ID,TAC_SCHEDULER_SERVICE_ACCOUNT=tac-seed-scheduler@$GCP_PROJECT_ID.iam.gserviceaccount.com" \
  --set-secrets="TAC_READ_API_TOKEN=tac-seed-read-api-token:latest"
```

Public access is required for the Vercel server. Every data route still requires the 256-bit read token. Only `/health` is unauthenticated. The API has no transaction endpoints. Do not use `/healthz` for Cloud Run probes because Cloud Run reserves some paths ending in `z`.

The same service also exposes a read-only MCP Streamable HTTP endpoint at `POST /mcp`. It uses the same Bearer token and contains only portfolio, transaction-ledger, and system-status reads. If a browser-based MCP client sends an Origin header, add its exact origin with `TAC_MCP_ALLOWED_ORIGINS`; unexpected origins are denied. Do not add transaction or signer capabilities to MCP.

After the first deployment:

```bash
export CLOUD_RUN_URL=$(gcloud run services describe tac-seed-api --region=us-central1 --format='value(status.url)')
gcloud run services update tac-seed-api --region=us-central1 --update-env-vars="TAC_SCHEDULER_AUDIENCE=$CLOUD_RUN_URL"

gcloud scheduler jobs create http tac-seed-hourly-monitor \
  --location=us-central1 \
  --schedule='0 * * * *' \
  --uri="$CLOUD_RUN_URL/internal/monitor" \
  --http-method=POST \
  --oidc-service-account-email="tac-seed-scheduler@$GCP_PROJECT_ID.iam.gserviceaccount.com" \
  --oidc-token-audience="$CLOUD_RUN_URL" \
  --attempt-deadline=60s \
  --max-retry-attempts=1
```

## Vercel

Import the GitHub repository as a Vercel project and set the Root Directory to `dashboard`. Select Hobby and configure only:

```text
TAC_API_URL=<CLOUD_RUN_URL>
TAC_READ_API_TOKEN=<same read-only token>
```

Never configure wallet, keystore, password, private key, or Google credentials in Vercel.

## Cost guard

Create a JPY 500 monthly alerts-only budget at 50%, 90%, and 100%. Alerts-only budgets do not stop charges. If the Cloud Billing console offers the Preview spend-cap budget for Cloud Run, additionally configure it below the absolute limit; reporting/enforcement can still be delayed.

Also:

- keep Cloud Run maximum instances at 1 and minimum at 0;
- keep exactly one Scheduler job;
- disable Artifact Analysis vulnerability scanning unless explicitly accepting its cost;
- configure Artifact Registry cleanup to retain only the newest two images;
- retain default Logging duration and do not export logs;
- review Billing and Vercel Usage monthly.

## Monitoring rollout

Keep Cloud Run at `--max=1` while the in-memory rate-limit backend is used. Deploy in this order:

1. `TAC_ALERT_MODE=log` and `TAC_RATE_LIMIT_MODE=observe`.
2. Configure the read-only Indexer in `shadow` and compare its result with explorer and RPC receipts.
3. Tune rate limits from `rate_limit` JSON events, then switch to `enforce`.
4. Store the Webhook URL in Secret Manager and switch alerts to `webhook` only after checking false positives.
5. Switch the Indexer to `write` only after gas attribution and duplicate checks pass.

The unauthenticated `GET /health` remains shallow. The authenticated `GET /api/v1/health/deep` verifies Base RPC/asset access and reports snapshot schema/time and Indexer mode without returning credentials.

Cloud Logging JSON events use `event` values `http_request`, `rpc_attempt`, `price_fetch`, `snapshot_generation`, `indexer_run`, `alert_transition`, `alert_delivery`, and `rate_limit`. Example free logs-based counters:

```bash
gcloud logging metrics create tac_seed_http_errors --description='TAC Seed HTTP 5xx' --log-filter='jsonPayload.event="http_request" AND jsonPayload.status>=500'
gcloud logging metrics create tac_seed_rpc_failures --description='TAC Seed RPC failures' --log-filter='jsonPayload.event="rpc_attempt" AND jsonPayload.outcome="failure"'
gcloud logging metrics create tac_seed_rate_limited --description='TAC Seed rate limit overages' --log-filter='jsonPayload.event="rate_limit" AND jsonPayload.overLimit=true'
```

Create Cloud Monitoring alert policies for sustained RPC failures, stale snapshots, Indexer lag, and failed Webhook delivery through the console or reviewed policy files. Do not include wallet secrets, bearer tokens, full RPC URLs, Indexer tokens, or Webhook URLs in filters or notification text.

Rollback order: set `TAC_ALERT_MODE=log`, `TAC_RATE_LIMIT_MODE=observe` (or `disabled` if it blocks Scheduler/Dashboard), and `TAC_BASE_INDEXER_MODE=disabled`. The versioned snapshot reader, verified RPC failover, manual ledger, Dashboard, and read-only API remain available. If any log contains a secret, disable the affected adapter, revoke the credential, and investigate before re-enabling it.

## First-money gate

Cloud deployment is read-only. Before any 1,000 JPYC transaction, verify the dashboard for at least 24 hours, run `verify-vault` locally, perform deposit locally, confirm shares, withdraw locally to the same wallet, and compare the chain state with the dashboard. No cloud component is authorized to sign.

## V0.1 HSM deployment preparation

This section prepares a separate execution identity. It does not send JPYC, approve, deposit, withdraw, or broadcast a Mainnet transaction. Creating an HSM key version starts the non-zero monthly KMS charge.

```bash
export KMS_LOCATION=us-central1
export KMS_KEY_RING=tac-seed
export KMS_KEY=ethereum-signer
export KMS_VERSION=1                 # pin this; never use latest
export EXECUTOR_SA="tac-seed-executor@$GCP_PROJECT_ID.iam.gserviceaccount.com"

gcloud services enable cloudkms.googleapis.com
gcloud kms keyrings create "$KMS_KEY_RING" --location="$KMS_LOCATION"
gcloud kms keys create "$KMS_KEY" \
  --location="$KMS_LOCATION" --keyring="$KMS_KEY_RING" \
  --purpose=asymmetric-signing --default-algorithm=ec-sign-secp256k1-sha256 \
  --protection-level=hsm

gcloud iam service-accounts create tac-seed-executor --display-name='TAC Seed HSM executor'
gcloud kms keys add-iam-policy-binding "$KMS_KEY" \
  --location="$KMS_LOCATION" --keyring="$KMS_KEY_RING" \
  --member="serviceAccount:$EXECUTOR_SA" --role=roles/cloudkms.signerVerifier
gcloud projects add-iam-policy-binding "$GCP_PROJECT_ID" \
  --member="serviceAccount:$EXECUTOR_SA" --role=roles/datastore.user
```

Confirm that `tac-seed-runtime` (API/MCP) is absent from the KMS key policy. The executor must use the full version resource:

```text
projects/<project>/locations/us-central1/keyRings/tac-seed/cryptoKeys/ethereum-signer/cryptoKeyVersions/1
```

Build the image as usual, then first deploy the executor with `EXECUTION_MODE=dry-run`. Do not add `TAC_READ_API_TOKEN`; do not make the executor public; do not point the existing monitoring Scheduler job at it.

```bash
gcloud run deploy tac-seed-executor \
  --image="$IMAGE" --region=us-central1 --no-allow-unauthenticated \
  --service-account="$EXECUTOR_SA" --execution-environment=gen2 \
  --cpu=1 --memory=512Mi --concurrency=1 --min=0 --max=1 --timeout=60 --no-cpu-boost \
  --set-env-vars="EXECUTION_MODE=dry-run,TAC_SIGNER_BACKEND=google-kms,TAC_KMS_KEY_VERSION=projects/$GCP_PROJECT_ID/locations/$KMS_LOCATION/keyRings/$KMS_KEY_RING/cryptoKeys/$KMS_KEY/cryptoKeyVersions/$KMS_VERSION,TAC_STORE_MODE=firestore,TAC_CHAIN_ID=1,TAC_WALLET_ADDRESS=$TAC_WALLET_ADDRESS,TAC_AUTO_DEPOSIT_ENABLED=false,TAC_MAX_TRANSACTION_JPYC=1000,TAC_MAX_DAILY_DEPOSIT_JPYC=1000,TAC_MAX_DAILY_WITHDRAW_JPYC=1000,GOOGLE_CLOUD_PROJECT=$GCP_PROJECT_ID"
```

Run `npm run build && npm run wallet:address` under an identity with `cloudkms.cryptoKeyVersions.viewPublicKey`. The printed address must exactly equal `TAC_WALLET_ADDRESS`; mismatch is a hard stop. `EXECUTION_MODE=dry-run` builds, validates, and simulates only. Signing and broadcasting are forbidden in this mode.

The HSM key created on 2026-08-12 derives `0x4ad3A45aaC0350902F9a03861060Eb13cC01D2d9`. It is the operational candidate and must be the `operational` entry in `TAC_MONITORED_WALLETS`. The existing wallet `0x1F82741e540C41750d66C4E46d3675ada040F446` remains a `legacy` monitor-only entry. Both addresses had zero ETH, JPYC, and Vault position at the migration check, so no asset transfer was required. A dummy EIP-1559 signing test recovered the HSM address successfully and was not broadcast. Executor deployment and funding remain separate gates.

Rollback: set `EXECUTION_MODE=disabled`, remove any executor trigger, and route no traffic to the executor. Do not destroy the key version during incident response; preserve it for address recovery and audit. The read-only API, MCP, dashboard, monitoring, and accounting continue independently.

See [`DISASTER_RECOVERY.md`](DISASTER_RECOVERY.md) for recovery data and checks.
