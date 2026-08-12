# TAC Seed read-only Cloud Run deployment

This deployment intentionally contains no wallet signer, keystore, password, private key, KMS signing permission, deposit endpoint, or withdrawal endpoint. Transactions remain local on the dedicated Mac wallet.

## Fixed-cost design

- Region: `us-central1` to use the reference free-tier pricing and co-locate Cloud Run, Firestore, and Artifact Registry.
- Cloud Run: request-based billing, `min=0`, `max=1`, 1 CPU, 512 MiB, concurrency 10.
- Scheduler: one hourly job.
- Firestore: the single `(default)` Standard database. Do not enable PITR, backups, TTL, or a named database.
- Artifact Registry: one Docker repository with cleanup policy; keep total stored images below 0.5 GiB.
- Secret Manager: one non-wallet read API token. Scheduler uses Google OIDC, not a stored shared secret.
- Vercel: Hobby, personal/non-commercial dashboard, server-side read token only.

Use a dedicated GCP project for TAC Seed. The Firestore Admin SDK uses IAM rather than Firestore Security Rules, so project isolation and the runtime's single `roles/datastore.user` grant are the practical V0 boundary.

## Required human values

```bash
export GCP_PROJECT_ID=your-project-id
export GCP_BILLING_ACCOUNT=000000-000000-000000
export TAC_WALLET_ADDRESS=0x...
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
  --set-env-vars="TAC_STORE_MODE=firestore,TAC_AUTO_DEPOSIT_ENABLED=false,TAC_CHAIN_ID=1,TAC_WALLET_ADDRESS=$TAC_WALLET_ADDRESS,GOOGLE_CLOUD_PROJECT=$GCP_PROJECT_ID,TAC_SCHEDULER_SERVICE_ACCOUNT=tac-seed-scheduler@$GCP_PROJECT_ID.iam.gserviceaccount.com" \
  --set-secrets="TAC_READ_API_TOKEN=tac-seed-read-api-token:latest"
```

Public access is required for the Vercel server. Every data route still requires the 256-bit read token. Only `/healthz` is unauthenticated. The API has no transaction endpoints.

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

## First-money gate

Cloud deployment is read-only. Before any 1,000 JPYC transaction, verify the dashboard for at least 24 hours, run `verify-vault` locally, perform deposit locally, confirm shares, withdraw locally to the same wallet, and compare the chain state with the dashboard. No cloud component is authorized to sign.
