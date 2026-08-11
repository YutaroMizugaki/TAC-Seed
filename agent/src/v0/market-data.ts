import { VAULT_ADDRESS } from "./constants.js";

const API_URL = "https://vault-api.secured.finance/vaults?hideAlways=true&orderBy=featuringScore&orderDirection=desc&strategiesDetails=withDetails&strategiesCondition=inQueue&chainIDs=1&limit=2500";

type VaultApiItem = { address: string; apr?: { netAPR?: number; forwardAPR?: { netAPR?: number } } };

export async function readReferenceApr(fetcher: typeof fetch = fetch) {
  const response = await fetcher(API_URL, { signal: AbortSignal.timeout(8_000) });
  if (!response.ok) throw new Error(`Secured Finance API returned ${response.status}`);
  const body = await response.json() as VaultApiItem[] | { vaults?: VaultApiItem[] };
  const vaults = Array.isArray(body) ? body : body.vaults ?? [];
  const vault = vaults.find((item) => item.address.toLowerCase() === VAULT_ADDRESS.toLowerCase());
  if (!vault) throw new Error("JPYC Vault absent from Secured Finance API");
  return {
    source: "Secured Finance API (reference only; not used for accounting)",
    fetchedAt: new Date().toISOString(),
    trailingNetAprPercent: vault.apr?.netAPR == null ? null : vault.apr.netAPR * 100,
    forwardNetAprPercent: vault.apr?.forwardAPR?.netAPR == null ? null : vault.apr.forwardAPR.netAPR * 100,
  };
}
