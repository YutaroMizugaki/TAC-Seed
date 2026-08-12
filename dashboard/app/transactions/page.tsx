import { api, type Transaction } from "../../lib/api";
import { formatJpyc } from "../../lib/format";
import { DataUnavailable } from "../unavailable";

export const dynamic = "force-dynamic";

export default async function Transactions() {
  try {
    return await TransactionsContent();
  } catch (error) {
    console.error("Transactions unavailable", error);
    return <DataUnavailable section="Transaction history" />;
  }
}

async function TransactionsContent() {
  const data = await api<{ transactions: Transaction[] }>("/api/v1/transactions?limit=50");
  return <><span className="eyebrow">Ledger</span><h2>Transactions</h2><p className="subtle">Firestoreに保存された最新50件。オンチェーン状態が最終的な正です。</p>
    <div className="table">{data.transactions.length === 0 ? <div className="empty">No transactions recorded.</div> : <table><thead><tr><th>Time</th><th>Type</th><th>Amount</th><th>Transaction</th></tr></thead><tbody>{data.transactions.map((tx, index) => <tr key={`${tx.timestamp}-${index}`}><td>{new Date(tx.timestamp).toLocaleString("ja-JP")}</td><td>{tx.type}</td><td>{tx.amountUsdc ? `${tx.amountUsdc} USDC` : tx.amountJpyc ? `${formatJpyc(tx.amountJpyc)} JPYC` : tx.amountEth ? `${tx.amountEth} ETH` : "—"}</td><td className="mono">{tx.txHash ? `${tx.txHash.slice(0, 10)}…${tx.txHash.slice(-6)}` : "—"}</td></tr>)}</tbody></table>}</div>
  </>;
}
