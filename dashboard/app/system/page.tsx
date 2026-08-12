import { api } from "../../lib/api";
import { compactAddress, formatPercentFromBps } from "../../lib/format";
import { DataUnavailable } from "../unavailable";

export const dynamic = "force-dynamic";

type SystemStatus = {
  mode: string; phase: string; chain: string; chainId: number; wallet: string;
  signerPresent: boolean; autoExecutionEnabled: boolean;
  assets: { usdc: string; eth: string };
  targets: { usdcBps: string; ethBps: string; toleranceBps: string };
  defi: { enabled: boolean; activationThresholdJpy: number };
  btc: { enabled: boolean; activationThresholdJpy: number };
};

export default async function System() {
  try {
    return await SystemContent();
  } catch (error) {
    console.error("System status unavailable", error);
    return <DataUnavailable section="System status" />;
  }
}

async function SystemContent() {
  const data = await api<SystemStatus>("/api/v1/system", 0);
  return <><span className="eyebrow">Runtime</span><h2>System</h2><p className="subtle">Cloud側は残高監視専用です。秘密鍵、Signer、自動送金機能はありません。</p><section className="grid">
    <article className="card wide"><label>Treasury</label><div className="row"><span>Phase</span><strong>{data.phase}</strong></div><div className="row"><span>Network</span><strong>{data.chain} ({data.chainId})</strong></div><div className="row"><span>Wallet</span><strong className="mono">{compactAddress(data.wallet)}</strong></div><div className="row"><span>Mode</span><strong>{data.mode.toUpperCase()}</strong></div></article>
    <article className="card wide"><label>Security Boundary</label><div className="row"><span>Cloud signer</span><strong>{data.signerPresent ? "PRESENT" : "NONE"}</strong></div><div className="row"><span>Auto execution</span><strong>{data.autoExecutionEnabled ? "ON" : "OFF"}</strong></div><div className="row"><span>Human approval</span><strong>REQUIRED</strong></div></article>
    <article className="card wide"><label>Assets</label><div className="row"><span>Canonical USDC</span><strong className="mono">{compactAddress(data.assets.usdc)}</strong></div><div className="row"><span>Gas</span><strong>Native ETH</strong></div></article>
    <article className="card wide"><label>Allocation Policy</label><div className="row"><span>USDC</span><strong>{formatPercentFromBps(data.targets.usdcBps)}</strong></div><div className="row"><span>ETH</span><strong>{formatPercentFromBps(data.targets.ethBps)}</strong></div><div className="row"><span>Tolerance</span><strong>±{formatPercentFromBps(data.targets.toleranceBps)}</strong></div></article>
    <article className="card wide"><label>Future Gates</label><div className="row"><span>DeFi</span><strong>{data.defi.enabled ? "ON" : `OFF until ¥${data.defi.activationThresholdJpy.toLocaleString("ja-JP")}`}</strong></div><div className="row"><span>BTC</span><strong>{data.btc.enabled ? "ON" : `OFF until ¥${data.btc.activationThresholdJpy.toLocaleString("ja-JP")}`}</strong></div></article>
  </section></>;
}
