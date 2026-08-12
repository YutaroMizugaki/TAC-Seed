import QRCode from "qrcode";
import { CopyButton } from "./copy-button";

export const dynamic = "force-dynamic";

const WALLET = process.env.TAC_BASE_WALLET_ADDRESS ?? "0x4ad3A45aaC0350902F9a03861060Eb13cC01D2d9";

const routes = [
  {
    asset: "USDC",
    network: "Base Mainnet",
    chainId: "8453",
    gas: "Base上のETH",
    contract: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    explorer: `https://basescan.org/address/${WALLET}`,
    accent: "stable",
    warning: "送金元でネットワークを必ず「Base」にしてください。Ethereum版USDCは別残高です。",
  },
  {
    asset: "ETH",
    network: "Base Mainnet",
    chainId: "8453",
    gas: "送金額とは別にBase上のETH",
    contract: null,
    explorer: `https://basescan.org/address/${WALLET}`,
    accent: "eth",
    warning: "Ethereum Mainnetではなく「Base」のETHを送ってください。",
  },
  {
    asset: "ethJPYC",
    network: "Ethereum Mainnet",
    chainId: "1",
    gas: "Ethereum Mainnet上のETH",
    contract: "0xE7C3D8C9a439feDe00D2600032D5dB0Be71C3c29",
    explorer: `https://etherscan.io/address/${WALLET}`,
    accent: "jpyc",
    warning: "JPYCをVaultコントラクトへ直接送らず、まずこの運用ウォレットへ送ってください。",
  },
] as const;

export default async function DepositPage() {
  const qr = await QRCode.toDataURL(WALLET, {
    errorCorrectionLevel: "H",
    margin: 2,
    width: 420,
    color: { dark: "#07110d", light: "#ffffff" },
  });

  return <>
    <span className="eyebrow">Receive assets</span>
    <h2>入金</h2>
    <p className="subtle">QRは受取アドレスだけを含みます。読み取り後、送金元で資産とネットワークを必ず照合してください。</p>

    <aside className="deposit-alert">
      <strong>最初は少額でテスト</strong>
      <span>着金をダッシュボードで確認してから残額を送ってください。現在は自動送金・自動Swapを行いません。</span>
    </aside>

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
          <code>{WALLET}</code>
          <CopyButton value={WALLET} />
        </div>

        <div className="deposit-details">
          <div><span>ガス代</span><strong>{route.gas}</strong></div>
          {route.contract ? <div><span>正規トークン</span><code>{route.contract}</code></div> : <div><span>トークン種別</span><strong>ネイティブETH</strong></div>}
        </div>

        <p className="deposit-warning">{route.warning}</p>
        <a className="explorer-link" href={route.explorer} target="_blank" rel="noreferrer">ブロックエクスプローラーで確認 ↗</a>
      </article>)}
    </section>

    <section className="deposit-checklist">
      <h3>送金前チェック</h3>
      <ol>
        <li>資産名とネットワークがカードの表示と一致している</li>
        <li>受取アドレスの先頭 <code>0x4ad3</code> と末尾 <code>D2d9</code> が一致している</li>
        <li>送信元に、そのネットワークのガス用資産がある</li>
        <li>初回は少額を送り、着金後に残額を送る</li>
      </ol>
    </section>
  </>;
}
