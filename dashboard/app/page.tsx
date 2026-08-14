import { api, type BasePortfolioStatus, type DefiOpportunities } from "../lib/api";
import { compactAddress, formatCurrency, formatPercentFromBps } from "../lib/format";
import { DataUnavailable } from "./unavailable";
import { DepositRebalance } from "./deposit-rebalance";

export const dynamic = "force-dynamic";

export default async function Overview() {
  try {
    return await OverviewContent();
  } catch (error) {
    console.error("Treasury overview unavailable", error);
    return <DataUnavailable />;
  }
}

async function OverviewContent() {
  const data = await api<BasePortfolioStatus>("/api/v1/portfolio", 0);
  const defi = data.degraded ? null : await api<DefiOpportunities>("/api/v1/opportunities", 300).catch(() => null);
  const riskWarning = !["IN_BAND", "EMPTY"].includes(data.risk);
  const total = data.totalValueJpy == null ? null : Number(data.totalValueJpy);
  const defiReady = total != null && data.defi != null && total >= Number(data.defi.activationThresholdJpy);
  return <>
    {data.degraded ? <aside className="degraded-banner"><strong>縮退表示</strong><span>Backendで価格と評価を検証できないため、Base上で検証できた緊急残高だけを表示しています。</span></aside> : null}
    <section className="hero">
      <span className="eyebrow">{data.chain} Network · {data.phase} · Read Only</span>
      <h1>{data.totalValueJpy == null ? "評価額を表示できません" : formatCurrency(data.totalValueJpy)} <span className="unit">総資産</span></h1>
      <p className="subtle">Wallet {compactAddress(data.wallet)} · Block {data.blockNumber.toLocaleString("ja-JP")} · {new Date(data.timestamp).toLocaleString("ja-JP")}</p>
    </section>
    <section className="grid">
      <article className="card"><label>USDC</label><div className="value">{data.assets.usdc.balance}<span className="unit">USDC</span></div><p className="subtle">{formatCurrency(data.assets.usdc.valueJpy ?? undefined)}</p></article>
      <article className="card"><label>ETH</label><div className="value">{Number(data.assets.eth.balance).toFixed(6)}<span className="unit">ETH</span></div><p className="subtle">{formatCurrency(data.assets.eth.valueJpy ?? undefined)} · ガス兼用</p></article>
      <article className="card"><label>Portfolio Health</label><div className={`value risk ${riskWarning ? "warn" : ""}`}>{data.risk}</div><p className="subtle">許容乖離 ±5%</p></article>

      {data.assets.usdc.allocationBps == null || data.assets.eth.allocationBps == null ? <article className="card wide"><label>Allocation</label><div className="value risk warn">UNKNOWN</div><p className="subtle">価格が検証できないため配分判定を停止しています。</p></article> : <article className="card wide"><label>Allocation</label>
        <div className="allocation"><div style={{ width: `${Number(data.assets.usdc.allocationBps) / 100}%` }} /><span /></div>
        <div className="row"><span>USDC</span><strong>{formatPercentFromBps(data.assets.usdc.allocationBps)} / 目標 {formatPercentFromBps(data.assets.usdc.targetBps)}</strong></div>
        <div className="row"><span>ETH</span><strong>{formatPercentFromBps(data.assets.eth.allocationBps)} / 目標 {formatPercentFromBps(data.assets.eth.targetBps)}</strong></div>
      </article>}

      {data.costs && data.costs.totalGasJpy != null && data.costs.averageGasJpy != null && data.costs.costRatioBps != null ? <article className="card wide"><label>Cost Monitoring</label>
        <div className="row"><span>Total Gas Cost</span><strong>{formatCurrency(data.costs.totalGasJpy)} ({data.costs.totalGasEth} ETH)</strong></div>
        <div className="row"><span>平均運用コスト</span><strong>{formatCurrency(data.costs.averageGasJpy)}</strong></div>
        <div className="row"><span>資産額に対する手数料率</span><strong>{formatPercentFromBps(data.costs.costRatioBps)}</strong></div>
        <div className="row"><span>記録済み取引</span><strong>{data.costs.recordedTransactions}件</strong></div>
      </article> : null}

      {data.assets.usdc.valueJpy != null && data.assets.eth.valueJpy != null ? <DepositRebalance
        currentUsdcJpy={data.assets.usdc.valueJpy}
        currentEthJpy={data.assets.eth.valueJpy}
        targetUsdcBps={data.assets.usdc.targetBps}
      /> : null}

      {data.defi && data.btc ? <article className="card wide"><label>Phase Gates</label>
        <div className="row"><span>DeFi Yield</span><strong>{defiReady ? "検討可能" : `停止中（${formatCurrency(data.defi.activationThresholdJpy)}から）`}</strong></div>
        <div className="row"><span>候補</span><strong>{data.defi.candidates.join(" / ")}</strong></div>
        <div className="row"><span>BTC枠</span><strong>{data.btc.enabled ? "有効" : `停止中（${formatCurrency(data.btc.activationThresholdJpy)}から）`}</strong></div>
      </article> : null}

      {defi?.opportunities.map((item) => <article className="card wide" key={item.protocol}><label>{item.protocol} · USDC候補</label>
        <div className="row"><span>30-day / current APY</span><strong>{item.apyPercent == null ? "取得不能" : `${item.apyPercent.toFixed(2)}%`}</strong></div>
        <div className="row"><span>TAC Seed Risk Score</span><strong>{item.riskScore}/100 · {item.riskLabel}</strong></div>
        <div className="row"><span>Status</span><strong>{defiReady ? "要・個別承認" : "10万円まで無効"}</strong></div>
        <p className="subtle">{item.note}。スコアはTAC Seed独自ヒューリスティックで、外部格付けではありません。</p>
      </article>)}

      {data.pricing ? <article className="card wide"><label>Pricing</label>
        <div className="row"><span>ETH / JPY</span><strong>{formatCurrency(data.pricing.ethJpy)}</strong></div>
        <div className="row"><span>USDC / JPY</span><strong>{formatCurrency(data.pricing.usdcJpy)}</strong></div>
        <div className="row"><span>Source</span><strong>{data.pricing.source}</strong></div>
        <div className="row"><span>Age</span><strong>{data.pricing.ageSeconds}秒 {data.pricing.stale ? "(STALE)" : ""}</strong></div>
      </article> : null}
    </section>
  </>;
}
