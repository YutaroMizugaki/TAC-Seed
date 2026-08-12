import { api, type PortfolioStatus } from "../lib/api";
import { compactAddress, formatJpyc, signed } from "../lib/format";

export const dynamic = "force-dynamic";

export default async function Overview() {
  const data = await api<PortfolioStatus>("/api/v1/portfolio", 0);
  const yieldNumber = Number(data.netYieldJpyc);
  const riskWarning = data.risk !== "NORMAL";
  return <>
    <section className="hero"><span className="eyebrow">Ethereum Mainnet · 全監視ウォレット</span><h1>{formatJpyc(data.accountingNavJpyc)} <span className="unit">JPYC NAV</span></h1><p className="subtle">運用候補 {compactAddress(data.wallet)} · Block {data.blockNumber.toLocaleString("ja-JP")} · {new Date(data.timestamp).toLocaleString("ja-JP")}</p></section>
    <section className="grid">
      <article className="card"><label>Liquid JPYC</label><div className="value">{formatJpyc(data.liquidJpyc)}<span className="unit">JPYC</span></div></article>
      <article className="card"><label>Yield Vault</label><div className="value">{formatJpyc(data.vaultAssetsJpyc)}<span className="unit">JPYC</span></div></article>
      <article className="card"><label>Net Yield</label><div className={`value ${yieldNumber >= 0 ? "positive" : "negative"}`}>{yieldNumber >= 0 ? "+" : ""}{formatJpyc(data.netYieldJpyc)}<span className="unit">JPYC</span></div></article>
      <article className="card"><label>Return</label><div className={`value ${(data.returnPercent ?? 0) >= 0 ? "positive" : "negative"}`}>{signed(data.returnPercent)}</div></article>
      <article className="card"><label>Withdrawable</label><div className="value">{data.withdrawablePercent.toFixed(2)}<span className="unit">%</span></div></article>
      <article className="card"><label>Risk</label><div className={`value risk ${riskWarning ? "warn" : ""}`}>{data.risk}</div></article>
      <article className="card wide"><label>Allocation</label><div className="row"><span>Vault</span><strong>{(Number(data.vaultRatioBps) / 100).toFixed(2)}%</strong></div><div className="row"><span>Target band</span><strong>90–98%</strong></div></article>
      <article className="card wide"><label>Controls</label><div className="row"><span>Auto Deposit</span><strong>{data.autoDepositEnabled ? "ON" : "OFF"}</strong></div><div className="row"><span>Emergency Pause</span><strong>{data.paused ? "PAUSED" : "READY"}</strong></div></article>
      {(data.wallets ?? []).map((wallet) => <article className="card wide" key={wallet.wallet}><label>{wallet.role === "operational" ? "HSM運用候補" : wallet.role === "legacy" ? "旧ウォレット" : "資金保管"}</label><div className="row"><span>Address</span><strong className="mono">{compactAddress(wallet.wallet)}</strong></div><div className="row"><span>Status</span><strong>{wallet.status}</strong></div><div className="row"><span>JPYC NAV</span><strong>{formatJpyc(wallet.accountingNavJpyc)} JPYC</strong></div><div className="row"><span>Liquid / Vault</span><strong>{formatJpyc(wallet.liquidJpyc)} / {formatJpyc(wallet.vaultAssetsJpyc)}</strong></div><div className="row"><span>Gas</span><strong>{wallet.gasEth} ETH</strong></div></article>)}
    </section>
  </>;
}
