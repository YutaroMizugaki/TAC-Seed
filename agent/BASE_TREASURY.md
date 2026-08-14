# TAC Seed Phase 0 — Base + USDC Treasury

Phase 0の標準構成はBase上のUSDC 70%・ETH 30%です。Cloud Run、Dashboard、MCPは読み取り専用で、秘密鍵・Signer・自動送金機能を持ちません。既存Ethereum/JPYC/Secured Financeコードは互換性のため残りますが、`TAC_TREASURY_MODE=legacy-jpyc`を明示しない限り標準監視には使いません。

## 監視対象

- Base chain ID: `8453`
- Base canonical USDC: `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`
- Native ETH: 資産兼ガス原資
- 目標配分: USDC 70% / ETH 30%（許容乖離 ±5%）
- DeFi / BTC: 総資産10万円までは無効

起動時と各スナップショットでchain ID、USDCのcode・symbol・decimalsを検証します。別USDCアドレスは設定で上書きできません。

## ローカル確認

```bash
cd agent
npm install

TAC_TREASURY_MODE=base-usdc \
TAC_BASE_WALLET_ADDRESS=0x... \
TAC_BASE_RPC_URL=https://mainnet.base.org \
npm run tac:base -- portfolio
```

円換算はCoinbase公開レートを参照します。再現可能なテストやネットワーク分離環境では、`TAC_ETH_JPY_PRICE`と`TAC_USDC_JPY_PRICE`を両方設定できます。取得失敗時に古い価格を正常値として扱いません。

## ガス代の記録

Baseの取引レシートで実際に支払ったETHを確認後、監査台帳へ記録します。この操作は送金・署名・ブロードキャストを行いません。

```bash
npm run tac:base -- gas:record --eth 0.000001 --tx-hash 0x...
```

Dashboardは記録済みGASイベントから、累計ガス代、平均ガス代、総資産に対する費用率を算出します。オンチェーン履歴の自動インデックスはPhase 0に含めません。

## 人間承認境界

```text
Backend / MCP / Dashboard: 残高・価格・配分・費用の読み取り
AI: 分析と提案
人間: 内容確認と承認
Wallet: MetaMask / Rabby等で操作
```

Cloud RunやVercelへ秘密鍵、seed phrase、keystore、wallet password、KMS署名権限を置かないでください。

## 10万円到達後

Aave/MorphoはAPYとTAC Seed独自Risk Scoreを候補表示するだけで、資金投入は別の実装・リスク審査・操作単位の承認後に行います。Risk Scoreは外部格付けではありません。BTC枠も同じ10万円ゲートを使い、Phase 0では購入を行いません。BaseでBTC枠を実装する際は、名称だけで決めず公式発行体・コントラクト・償還構造を再検証してからWBTCまたはcbBTCを固定します。

実装順と「やらないこと」はリポジトリルートの [`ROADMAP.md`](../ROADMAP.md) を参照してください。10万円到達は自動で DeFi を有効化しません。
