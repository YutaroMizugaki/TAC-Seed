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

本番では`TAC_BASE_RPC_URLS=https://primary.example,https://secondary.example`を優先順位順に設定できます。未設定時は従来の`TAC_BASE_RPC_URL`を使用します。空要素、重複、HTTP(S)以外は起動時に拒否します。各providerはchain IDとcanonical USDCを独立検証し、block number、block hash、ETH、USDCを同じprovider・同じblock tagから読みます。失敗時は読取単位全体をsecondaryで再実行し、短時間circuitを開きます。応答とログにはURLではなくhash化したprovider IDだけを残します。

円換算はCoinbase公開レートを参照します。再現可能なテストやネットワーク分離環境では、`TAC_ETH_JPY_PRICE`と`TAC_USDC_JPY_PRICE`を両方設定できます。取得失敗時に古い価格を正常値として扱いません。

Portfolio snapshotは`schemaVersion: 1`、生成時刻、chain/block、RPC provider ID、価格の`observedAt`/`fetchedAt`/`ageSeconds`、cache利用有無を返します。`TAC_PRICE_MAX_AGE_SECONDS`（既定900秒）を超えた価格では円評価、配分、DeFi比較を返さず、`PRICING_STALE`とします。versionなしの旧Firestore documentは読み取り境界でv1へ変換して記録し、未知versionは拒否します。

Backend停止時のDashboard直接フォールバックは、Base chain IDとcanonical USDCのcode・decimals・symbolを検証できた同一blockのETH/USDC残高だけを表示します。価格、円評価、配分、DeFi、ガス円換算は表示せず、`BACKEND_UNAVAILABLE`の縮退バナーを出します。

## ガス代の記録

Baseの取引レシートで実際に支払ったETHを確認後、監査台帳へ記録します。この操作は送金・署名・ブロードキャストを行いません。

```bash
npm run tac:base -- gas:record --eth 0.000001 --tx-hash 0x...
```

Dashboardは記録済みGASイベントから、累計ガス代、平均ガス代、総資産に対する費用率を算出します。手動記録は後方互換として維持し、任意の読み取り専用Indexerで自動補完できます。

## 読み取り専用Indexer

`TAC_BASE_INDEXER_MODE`は`disabled`（既定）、`shadow`、`write`の順で段階導入します。`TAC_BASE_INDEXER_URL`はprovider非依存の正規化JSON adapterで、tokenは読み取り専用権限に限定します。token未設定時は安全に無効化され、portfolio APIは停止しません。

Indexerは履歴候補を列挙するだけです。監視walletがsenderの取引だけをBase RPC receiptで再検証し、`gasUsed * effectiveGasPrice`をGAS台帳へ記録します。成功・失敗取引の双方を記録し、受信取引のgasは計上しません。`(8453, txHash, GAS)`を冪等キーにするため、手動記録と自動記録は重複しません。Firestoreの`base_indexer_checkpoint`はblock number/hash/cursorを保持し、既定20blockを巻き戻して再検証します。receipt不一致・取得不能は`UNVERIFIED`として記録せず、通知対象にします。

初回は`shadow`でexplorer、receipt、既存手動台帳と比較してください。重複・欠損・gas帰属誤りがあれば`disabled`へ戻し、checkpointを進めないでください。

## Alert・metrics・rate limit

`TAC_ALERT_MODE=log`を初期値とし、`LOW_GAS`、価格停止/陳腐化、残高急変、snapshot stale、RPC全停止、Indexer遅延、chain/asset mismatchを状態遷移としてFirestoreへ保存します。同じ異常は`TAC_ALERT_COOLDOWN_SECONDS`内で抑止し、復旧は一度だけ通知します。残高急変は`TAC_ALERT_BALANCE_CHANGE_ABSOLUTE_JPY`と`TAC_ALERT_BALANCE_CHANGE_PERCENT`の両方を明示した場合のみ有効です。Webhookは`TAC_ALERT_MODE=webhook`と`TAC_ALERT_WEBHOOK_URL`で有効化し、配信失敗はsnapshot保存を失敗させません。

HTTP、RPC、価格、snapshot、Indexer、alert、rate limitはCloud Loggingで集計可能なJSON eventを出します。Authorization、token、Webhook URL、credential入りURL、外部レスポンス本文は出力しません。

rate limitは`disabled`/`observe`/`enforce`を段階切替できます。`/health`はIP、認証失敗はIP、`/api/v1/*`と`/mcp`はtoken fingerprint、`/internal/monitor`はScheduler identity単位です。超過時は`429`と`Retry-After`を返します。メモリbackendはCloud Run `max=1`専用であり、複数instance化前に共有backendへ交換してください。`/health`は依存先を読まないshallow healthのまま、`GET /api/v1/health/deep`はBearer認証後にRPC/asset、snapshot、Indexer設定を確認します。Cloud Runでは末尾が`z`の一部パスが予約されるため、デプロイ後のprobeには`/healthz`を使用しません。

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
