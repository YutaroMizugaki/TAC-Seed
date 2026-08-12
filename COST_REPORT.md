# TAC Seed V0 monthly cost estimate

Pricing snapshot checked 2026-08-12. Free quotas are generally aggregated by billing account, can change, and may already be consumed by other projects. The estimate assumes one wallet, one hourly monitor, low personal dashboard traffic, and `us-central1`.

| Service | Estimated TAC Seed usage | Free allowance checked | Overage trigger | Expected monthly cost |
|---|---:|---:|---|---:|
| Cloud Run | ~730 monitor calls plus low dashboard traffic; typically seconds per cold request | 2M requests, 180k vCPU-s, 360k GiB-s monthly for request billing | traffic/latency beyond those quotas; outbound internet beyond applicable network free allowance | ¥0 |
| Firestore Standard `(default)` | ~730 current-snapshot writes; normally <10k reads; transaction ledger is sparse; <10 MiB | 1 GiB, 50k reads/day, 20k writes/day, 20k deletes/day, 10 GiB outbound/month | named DB, backups/PITR/TTL, unusually high dashboard traffic or polling | ¥0 |
| Cloud Scheduler | 1 hourly job | 3 jobs/month per billing account | fourth job across the billing account | ¥0 |
| Secret Manager | 1 active read-token version; Cloud Run injection on revisions | 6 active versions and 10k accesses/month per billing account | retained old versions or frequent secret access above quota | ¥0 |
| Cloud Logging | a few structured status/error lines per hour | first 50 GiB/project/month, default retention included | verbose/debug/RPC payload logging or retention over default | ¥0 |
| Cloud Build | occasional deployment, normally <30 build-minutes/month | 2,500 promotional e2-standard-2 minutes/month per billing account | frequent builds or non-free worker type | ¥0 |
| Artifact Registry | one compressed Node image, keep newest 2 and total under 0.5 GiB | 0.5 GiB-month per billing account | stale images push total above 0.5 GiB; scanning if enabled | ¥0 |
| Ethereum RPC | hourly reads and occasional dashboard fallback via PublicNode | public endpoint advertised as free; no contractual quota assumed | provider policy/reliability change; use `TAC_RPC_URL` to replace | ¥0 |
| Vercel Hobby | 3 dynamic read-only pages with cached upstream fetches, personal use | free Hobby limits; 1M function invocations, 4 CPU-hours, 360 GB-hours and other included usage | non-personal/commercial use or limits exceeded; Hobby is normally paused rather than billed | ¥0 |
| Cloud KMS / HSM | 1 pinned secp256k1 HSM key version plus low-volume signing | no zero-cost assumption | additional active key versions and signing operations | about US$3.00 (Google Cloud console displayed ¥491.235/month on 2026-08-12) |

## Expected fixed infrastructure cost

```text
Approximately ¥500 / month after the HSM key version is created
```

Ethereum transaction Gas is excluded. Domain purchase is excluded; use the Vercel-provided domain to keep fixed cost zero.

## Non-guarantees

- Enabling Google Cloud billing permits overage charges; free tier is not a hard cap.
- An alerts-only budget does not stop spending. Cloud Run spend caps are Preview, service-specific, and not instantaneous.
- Artifact Registry is the easiest accidental small charge: enforce cleanup and inspect total bytes.
- Public RPC availability is not an SLA. A failure must stop monitoring; it must never trigger a deposit.

## Official pricing references

- [Cloud Run pricing](https://cloud.google.com/run/pricing)
- [Firestore pricing and free quota](https://cloud.google.com/firestore/pricing)
- [Cloud Scheduler pricing](https://cloud.google.com/scheduler/pricing)
- [Secret Manager pricing](https://cloud.google.com/secret-manager/pricing)
- [Cloud Logging pricing](https://cloud.google.com/logging#pricing)
- [Cloud Build pricing](https://cloud.google.com/build/pricing)
- [Artifact Registry pricing](https://cloud.google.com/artifact-registry/pricing)
- [Vercel Hobby limits](https://vercel.com/docs/plans/hobby)
- [PublicNode Ethereum endpoint](https://ethereum.publicnode.com/)
- [Google Cloud budget alert limitations](https://cloud.google.com/billing/docs/how-to/budgets)
- [Cloud KMS pricing](https://cloud.google.com/kms/pricing)
