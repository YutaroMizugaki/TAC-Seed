import { getAddress } from "ethers";
import { BASE_USDC_ADDRESS } from "./config.js";
import { BASE_SNAPSHOT_SCHEMA_VERSION, type BaseTreasurySnapshot } from "./treasury-service.js";
import { priceAgeSeconds } from "./price-provider.js";

type RecordValue = Record<string, unknown>;

function record(value: unknown, name: string): RecordValue {
  if (value == null || typeof value !== "object" || Array.isArray(value)) throw new Error(`${name} must be an object`);
  return value as RecordValue;
}

function validateV1(value: RecordValue): BaseTreasurySnapshot {
  if (value.schemaVersion !== BASE_SNAPSHOT_SCHEMA_VERSION) throw new Error(`Unsupported Base snapshot schemaVersion: ${String(value.schemaVersion)}`);
  if (value.chainId !== 8453 || !Number.isInteger(value.blockNumber)) throw new Error("Base snapshot chain or block is invalid");
  if (typeof value.wallet !== "string") throw new Error("Base snapshot wallet is invalid");
  getAddress(value.wallet);
  const assets = record(value.assets, "Base snapshot assets");
  const usdc = record(assets.usdc, "Base snapshot USDC");
  if (typeof usdc.address !== "string" || getAddress(usdc.address) !== BASE_USDC_ADDRESS) {
    throw new Error("Base snapshot canonical USDC is invalid");
  }
  const provenance = record(value.provenance, "Base snapshot provenance");
  if (provenance.chainId !== 8453 || provenance.blockNumber !== value.blockNumber || typeof provenance.rpcProvider !== "string") {
    throw new Error("Base snapshot provenance is invalid");
  }
  if (value.pricing != null) {
    const pricing = record(value.pricing, "Base snapshot pricing");
    if (typeof pricing.observedAt !== "string" || typeof pricing.fetchedAt !== "string" || typeof pricing.stale !== "boolean") {
      throw new Error("Base snapshot pricing observation is invalid");
    }
  }
  return value as unknown as BaseTreasurySnapshot;
}

export function readBaseSnapshotDocument(
  value: unknown,
  maxPriceAgeSeconds = 900,
  now = new Date(),
): { snapshot: BaseTreasurySnapshot; legacy: boolean } {
  const source = record(value, "Base snapshot");
  if (source.schemaVersion != null) return { snapshot: validateV1(source), legacy: false };

  const timestamp = typeof source.timestamp === "string" ? source.timestamp : "";
  if (!Number.isFinite(Date.parse(timestamp))) throw new Error("Legacy Base snapshot timestamp is invalid");
  const pricingSource = source.pricing == null ? null : record(source.pricing, "Legacy Base snapshot pricing");
  const observedAt = typeof pricingSource?.observedAt === "string"
    ? pricingSource.observedAt
    : typeof pricingSource?.timestamp === "string" ? pricingSource.timestamp : timestamp;
  const ageSeconds = priceAgeSeconds(observedAt, now);
  const stale = ageSeconds > maxPriceAgeSeconds;
  const assets = record(source.assets, "Legacy Base snapshot assets");
  const usdc = record(assets.usdc, "Legacy Base snapshot USDC");
  const eth = record(assets.eth, "Legacy Base snapshot ETH");
  const costs = record(source.costs, "Legacy Base snapshot costs");
  const blockNumber = Number(source.blockNumber);

  const converted: RecordValue = {
    ...source,
    schemaVersion: BASE_SNAPSHOT_SCHEMA_VERSION,
    generatedAt: timestamp,
    degraded: stale,
    totalValueJpy: stale ? null : source.totalValueJpy,
    assets: {
      usdc: { ...usdc, valueJpy: stale ? null : usdc.valueJpy, allocationBps: stale ? null : usdc.allocationBps },
      eth: { ...eth, valueJpy: stale ? null : eth.valueJpy, allocationBps: stale ? null : eth.allocationBps },
    },
    costs: {
      ...costs,
      totalGasJpy: stale ? null : costs.totalGasJpy,
      averageGasJpy: stale ? null : costs.averageGasJpy,
      costRatioBps: stale ? null : costs.costRatioBps,
    },
    pricing: pricingSource ? {
      ...pricingSource,
      observedAt,
      fetchedAt: typeof pricingSource.fetchedAt === "string" ? pricingSource.fetchedAt : timestamp,
      ageSeconds,
      stale,
    } : null,
    allocationStatus: stale ? "UNKNOWN" : source.allocationStatus,
    risk: stale ? "PRICING_STALE" : source.risk,
    provenance: {
      chainId: 8453,
      blockNumber,
      rpcProvider: "legacy-v0",
      ...(typeof pricingSource?.source === "string" && { priceSource: pricingSource.source }),
      cached: true,
    },
  };
  return { snapshot: validateV1(converted), legacy: true };
}

export function assertBaseSnapshotV1(value: unknown): BaseTreasurySnapshot {
  return validateV1(record(value, "Base snapshot"));
}
