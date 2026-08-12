import { api } from "../../lib/api";
import { compactAddress, formatJpyc } from "../../lib/format";

export const dynamic = "force-dynamic";

type SystemStatus = { mode:string; wallet?:string; wallets:Array<{role:string;address:string}>; autoDepositEnabled:boolean; pause:{paused:boolean;updatedAt:string;reason?:string}; limits:{maxPositionJpyc:string;maxTransactionJpyc:string}; vault:{chainId:string;VAULT_ADDRESS:string;STRATEGY_ADDRESS:string;implementation:string;apiVersion:string;vaultShutdown:boolean;strategyShutdown:boolean} };

export default async function System() {
  const data = await api<SystemStatus>("/api/v1/system", 0);
  return <><span className="eyebrow">Runtime</span><h2>System</h2><p className="subtle">Cloud側にSigner、keystore、wallet passwordはありません。</p><section className="grid">
    <article className="card wide"><label>Execution</label><div className="row"><span>Mode</span><strong>{data.mode.toUpperCase()}</strong></div><div className="row"><span>Chain ID</span><strong>{data.vault.chainId}</strong></div><div className="row"><span>Operational candidate</span><strong className="mono">{data.wallet ? compactAddress(data.wallet) : "未設定"}</strong></div><div className="row"><span>Auto Deposit</span><strong>OFF</strong></div></article>
    <article className="card wide"><label>Monitored wallets</label>{data.wallets.map((wallet) => <div className="row" key={wallet.address}><span>{wallet.role.toUpperCase()}</span><strong className="mono">{compactAddress(wallet.address)}</strong></div>)}</article>
    <article className="card wide"><label>Limits</label><div className="row"><span>Maximum position</span><strong>{formatJpyc(data.limits.maxPositionJpyc,0)} JPYC</strong></div><div className="row"><span>Maximum transaction</span><strong>{formatJpyc(data.limits.maxTransactionJpyc,0)} JPYC</strong></div><div className="row"><span>Pause</span><strong>{data.pause.paused ? "PAUSED" : "READY"}</strong></div></article>
    <article className="card wide"><label>Verified Vault</label><div className="row"><span>Version</span><strong>{data.vault.apiVersion}</strong></div><div className="row"><span>Vault</span><strong className="mono">{compactAddress(data.vault.VAULT_ADDRESS)}</strong></div><div className="row"><span>Implementation</span><strong className="mono">{compactAddress(data.vault.implementation)}</strong></div></article>
    <article className="card wide"><label>Strategy</label><div className="row"><span>Address</span><strong className="mono">{compactAddress(data.vault.STRATEGY_ADDRESS)}</strong></div><div className="row"><span>Vault shutdown</span><strong>{String(data.vault.vaultShutdown)}</strong></div><div className="row"><span>Strategy shutdown</span><strong>{String(data.vault.strategyShutdown)}</strong></div></article>
  </section></>;
}
