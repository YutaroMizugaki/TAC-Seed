import QRCode from "qrcode";
import { api, type BasePortfolioStatus } from "../../lib/api";
import { formatCurrency } from "../../lib/format";
import { addressPreview, configuredWalletAddress, sameAddress } from "../../lib/wallet";
import { DataUnavailable } from "../unavailable";
import { CopyButton } from "./copy-button";

export const dynamic = "force-dynamic";

const routes = [
  {
    asset: "USDC",
    network: "Base Mainnet",
    chainId: "8453",
    gas: "Base上のETH",
    contract: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    explorerHost: "https://basescan.org/address",
    accent: "stable",
    warning: "送金元でネットワークを必ず「Base」にしてください。Ethereum版USDCは別残高です。",
  },
  {
    asset: "ETH",
    network: "Base Mainnet",
    chainId: "8453",
    gas: "送金額とは別にBase上のETH",
    contract: null,
    explorerHost: "https://basescan.org/address",
    accent: "eth",
    warning: "Ethereum Mainnetではなく「Base」のETHを送ってください。",
  },
  {
    asset: "ethJPYC",
    network: "Ethereum Mainnet",
    chainId: "1",
    gas: "Ethereum Mainnet上のETH",
    contract: "0xE7C3D8C9a439feDe00D2600032D5dB0Be71C3c29",
    explorerHost: "https://etherscan.io/address",
    accent: "jpyc",
    warning: "JPYCをVaultコントラクトへ直接送らず、まずこの運用ウォレットへ送ってください。OverviewはBaseのUSDC/ETHのみ表示するため、ethJPYCの着金はここには出ません。",
  },
] as const;

type DepositView = {
  wallet: string | null;
  portfolio: BasePortfolioStatus | null;
  blockedReason: "mismatch" | "unavailable" | null;
};

async function resolveDeposit(): Promise<DepositView> {
  const configured = configuredWalletAddress();
  try {
    const portfolio = await api<BasePortfolioStatus>("/api/v1/portfolio", 0);
    if (!sameAddress(portfolio.wallet, configured)) {
      return { wallet: null, portfolio: null, blockedReason: "mismatch" };
    }
    return { wallet: configured, portfolio, blockedReason: null };
  } catch {
    return { wallet: null, portfolio: null, blockedReason: "unavailable" };
  }
}

export default async function DepositPage() {
  try {
    return await DepositContent();
  } catch (error) {
    console.error("Deposit page unavailable", error);
    return <DataUnavailable section="Deposit addresses" />;
  }
}

function balanceNote(portfolio: BasePortfolioStatus): string {
  if (portfolio.risk === "STALE") {
    return "ライブ読み取りに失敗したためキャッシュを表示しています。着金直後は反映されていない可能性があります。";
  }
  if (portfolio.risk === "PRICING_UNAVAILABLE" || portfolio.pricing.source === "unavailable") {
    return `${new Date(portfolio.timestamp).toLocaleString("ja-JP")} 時点のオンチェーン残高です。円換算は取得できていません。`;
  }
  if (portfolio.pricing.source.includes("cached rates")) {
    return `${new Date(portfolio.timestamp).toLocaleString("ja-JP")} 時点のオンチェーン残高です。円換算はキャッシュ価格です。`;
  }
  return `${new Date(portfolio.timestamp).toLocaleString("ja-JP")} 時点の読み取りです。`;
}

async function DepositContent() {
  const { wallet, portfolio, blockedReason } = await resolveDeposit();
  const preview = wallet ? addressPreview(wallet) : null;
  const qr = wallet
    ? await QRCode.toDataURL(wallet, {
      errorCorrectionLevel: "H",
      margin: 2,
      width: 420,
      color: { dark: "#07110d", light: "#ffffff" },
    })
    : null;
  const stale = portfolio?.risk === "STALE";

  return <>
    <span className="eyebrow">Receive assets</span>
    <h2>入金</h2>
    <p className="subtle">QRは受取アドレスだけを含みます。読み取り後、送金元で資産とネットワークを必ず照合してください。</p>

    {blockedReason ? <aside className="deposit-alert danger">
      <strong>入金QRを停止しています</strong>
      <span>{blockedReason === "mismatch"
        ? "APIのウォレットとダッシュボード設定が一致しないため、QRとコピーは表示しません。送金せず、TAC_BASE_WALLET_ADDRESSを確認してください。"
        : "受取アドレスを確認できないため、QRとコピーは表示しません。復旧後に再読み込みしてください。"}</span>
    </aside> : <aside className="deposit-alert">
      <strong>最初は少額でテスト</strong>
      <span>着金を下のBase残高で確認してから残額を送ってください。現在は自動送金・自動Swapを行いません。</span>
    </aside>}

    <section className="deposit-balances">
      <h3>現在のBase残高</h3>
      {wallet && portfolio && !stale ? <>
        <div className="deposit-results">
          <div><span>USDC</span><strong>{portfolio.assets.usdc.balance}</strong></div>
          <div><span>ETH</span><strong>{Number(portfolio.assets.eth.balance).toFixed(6)}</strong></div>
          <div><span>総資産</span><strong>{formatCurrency(portfolio.totalValueJpy)}</strong></div>
          <div><span>Block</span><strong>{portfolio.blockNumber.toLocaleString("ja-JP")}</strong></div>
        </div>
        <p className="subtle">{balanceNote(portfolio)}</p>
      </> : <p className="form-error">{blockedReason === "mismatch"
        ? "ウォレット不一致のため残高も表示しません。"
        : stale
          ? "キャッシュ残高は着金確認に使いません。ライブ読み取りの復旧後に再読み込みしてください。"
          : "残高を取得できませんでした。着金確認はライブ残高が戻ってから行ってください。"}</p>}
    </section>

    {wallet && qr && preview ? <>
      <section className="deposit-grid">
        {routes.map((route) => <article className={`deposit-card ${route.accent}`} key={route.asset}>
          <div className="deposit-card-heading">
            <div><span className="asset-name">{route.asset}</span><strong>{route.network}</strong></div>
            <span className="chain-pill">Chain ID {route.chainId}</span>
          </div>

          {/* All three routes intentionally use the same EVM account. Network selection happens in the sending wallet. */}
          <img className="deposit-qr" src={qr} width="210" height="210" alt={`${route.asset}を${route.network}で入金する受取アドレスQRコード`} />

          <div className="address-block">
            <span>受取アドレス</span>
            <code>{wallet}</code>
            <CopyButton value={wallet} />
          </div>

          <div className="deposit-details">
            <div><span>ガス代</span><strong>{route.gas}</strong></div>
            {route.contract ? <div><span>正規トークン</span><code>{route.contract}</code><CopyButton value={route.contract} label="コントラクトをコピー" /></div> : <div><span>トークン種別</span><strong>ネイティブETH</strong></div>}
          </div>

          <p className="deposit-warning">{route.warning}</p>
          <a className="explorer-link" href={`${route.explorerHost}/${wallet}`} target="_blank" rel="noreferrer">ブロックエクスプローラーで確認 ↗</a>
        </article>)}
      </section>

      <section className="deposit-checklist">
        <h3>送金前チェック</h3>
        <ol>
          <li>資産名とネットワークがカードの表示と一致している</li>
          <li>受取アドレスの先頭 <code>{preview.prefix}</code> と末尾 <code>{preview.suffix}</code> が一致している</li>
          <li>送信元に、そのネットワークのガス用資産がある</li>
          <li>初回は少額を送り、着金後に残額を送る</li>
        </ol>
      </section>
    </> : null}
  </>;
}
