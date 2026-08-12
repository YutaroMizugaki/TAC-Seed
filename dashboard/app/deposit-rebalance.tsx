"use client";

import { useMemo, useState } from "react";

const yen = new Intl.NumberFormat("ja-JP", { style: "currency", currency: "JPY", maximumFractionDigits: 0 });

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

export function DepositRebalance({ currentUsdcJpy, currentEthJpy, targetUsdcBps }: {
  currentUsdcJpy: string; currentEthJpy: string; targetUsdcBps: string;
}) {
  const [deposit, setDeposit] = useState("5000");
  const plan = useMemo(() => {
    const amount = Number(deposit);
    const usdc = Number(currentUsdcJpy);
    const eth = Number(currentEthJpy);
    const target = Number(targetUsdcBps) / 10_000;
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(usdc) || !Number.isFinite(eth)) return null;
    const total = usdc + eth + amount;
    const usdcDeposit = clamp(total * target - usdc, 0, amount);
    const ethDeposit = amount - usdcDeposit;
    return {
      usdcDeposit, ethDeposit,
      usdcBps: total === 0 ? 0 : (usdc + usdcDeposit) / total * 100,
      ethBps: total === 0 ? 0 : (eth + ethDeposit) / total * 100,
    };
  }, [currentEthJpy, currentUsdcJpy, deposit, targetUsdcBps]);

  return <article className="card full deposit-plan">
    <label>ノンセル・リバランス入金</label>
    <p className="subtle">売却せず、新しい入金だけを不足している資産へ振り分けます。提案のみで、自動購入はしません。</p>
    <div className="deposit-input">
      <span>入金予定額</span>
      <input aria-label="入金予定額（円）" inputMode="numeric" min="1" step="1" type="number" value={deposit} onChange={(event) => setDeposit(event.target.value)} />
      <span>円</span>
    </div>
    {plan ? <div className="deposit-results">
      <div><span>USDCへ</span><strong>{yen.format(Math.round(plan.usdcDeposit))}</strong></div>
      <div><span>ETHへ</span><strong>{yen.format(Math.round(plan.ethDeposit))}</strong></div>
      <div><span>売却</span><strong>￥0</strong></div>
      <div><span>入金後比率</span><strong>USDC {plan.usdcBps.toFixed(1)}% / ETH {plan.ethBps.toFixed(1)}%</strong></div>
    </div> : <p className="form-error">1円以上の入金額を入力してください。</p>}
  </article>;
}
