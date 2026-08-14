# Codex実行タスク: TAC Seed監視基盤の完成

## 指示

最初に以下を実際に読み、READMEだけで判断しないこと。

1. `MONITORING_FOUNDATION_IMPLEMENTATION.md`
2. `README.md`
3. `agent/BASE_TREASURY.md`
4. `agent/src/base/`
5. `agent/src/cloud/server.ts`
6. `agent/src/v0/firestore-stores.ts`
7. `agent/src/v0/ledger.ts`
8. `dashboard/lib/api.ts`
9. `dashboard/lib/direct-base.ts`
10. `dashboard/app/`

`MONITORING_FOUNDATION_IMPLEMENTATION.md`を正とし、Phase AからPhase Dまで順番に実装すること。各Phaseは独立した論理コミットにし、前Phaseのテストを通してから次へ進むこと。

## 目的

Base Mainnet上のUSDC/ETH読み取り専用監視について、RPC、価格API、Indexer、キャッシュの一部が停止しても、古い値や未検証値を正常値として表示しない基盤を作る。

## 絶対条件

- Cloud API、MCP、DashboardにSigner、秘密鍵、seed phrase、keystore、KMS署名権限を追加しない。
- 署名、送金、approve、Swap、DeFi deposit、自動リバランスを実装しない。
- Base chain IDは8453に固定する。
- canonical USDCは`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`に固定する。
- chain ID、USDC code、decimals、symbolを検証できないproviderの値を採用しない。
- DashboardへBackendの円換算、配分、risk判定を複製しない。
- Dashboard直接フォールバックは、検証済みのblock number、ETH残高、USDC残高だけを返す。
- staleまたは取得不能な価格で、円評価、配分、DeFi比較を正常表示しない。
- 外部Indexerのガス値を信用せず、Base RPC receiptの`gasUsed * effectiveGasPrice`で検証する。
- API token、Webhook URL、Indexer token、credential入りRPC URLをログへ出さない。
- 既存のlegacy JPYCモードとFundOS contractsの挙動を壊さない。
- 新しい依存を追加する場合は最新安定版をpackage managerで追加し、必要性を説明する。

## 実装順

### Commit 1: Phase A

- version付きBase snapshot DTO
- legacy snapshot v0 reader
- 価格の`observedAt`、`fetchedAt`、`ageSeconds`、`stale`
- `TAC_PRICE_MAX_AGE_SECONDS`
- `PRICING_STALE`と`PRICING_UNAVAILABLE`の区別
- Dashboardの未対応version拒否
- Dashboard直接フォールバックの残高限定化
- degraded banner

### Commit 2: Phase B

- `TAC_BASE_RPC_URLS`と既存`TAC_BASE_RPC_URL`の後方互換
- 優先順位付きfailover
- provider単位のchain/asset検証
- circuit breaker
- 同一provider・同一block tagによるsnapshot読取
- provider ID、block hash、cache有無のprovenance
- Dashboard緊急残高のchain/asset検証

### Commit 3: Phase C

- provider非依存`BaseTransactionSource`
- 履歴provider adapter
- RPC receipt検証
- Base outgoing transactionのガス自動記録
- `(chainId, txHash, ledgerType)`による冪等upsert
- Firestore checkpoint
- 再編成を考慮した巻き戻し再検証
- Schedulerへの接続
- Indexer未設定時の安全な無効化
- 手動gas記録との重複防止

標準JSON-RPCだけで任意EOAの完全な履歴を列挙できるとは仮定しないこと。履歴providerの選択が必要な場合はadapter境界を維持し、設定・ドキュメント・テストfixtureを追加すること。

### Commit 4: Phase D

- 状態遷移型alert engine
- LOW_GAS、価格停止、残高急変、snapshot stale、RPC全停止、Indexer遅延、chain/asset mismatch
- cooldownと一度だけの復旧通知
- 構造化ログ
- 任意Webhook adapter
- route・認証状態別rate limit
- `429`と`Retry-After`
- HTTP/RPC/price/snapshot/indexer/alert/rate-limitのmetrics event
- `/healthz`のshallow維持と、認証付きdeep health endpoint

## 設計上の注意

- API互換性が必要なら、versionフィールドを既存DTOのトップレベルへ追加してよい。全面的なenvelope化は必須ではない。ただしFirestore、API、MCP、Dashboardで同じversion契約を使うこと。
- legacy snapshotの変換は読み取り境界で行い、変換利用を構造化ログへ残すこと。
- RPC failover時に、あるproviderのblock numberと別providerの残高を合成しないこと。provider切替時は読取単位全体を再実行すること。
- Coinbase exchange-ratesが市場の観測時刻を返さない場合、取得完了時刻を`observedAt`として扱い、その意味をsourceまたはドキュメントに明記すること。
- メモリ内rate limitはCloud Run `max=1`でのみ正確である。交換可能なinterfaceにし、この制約をデプロイ文書へ記載すること。
- 通知失敗はsnapshot保存や読み取りAPIを失敗させないこと。
- alert、Indexer、rate-limit enforcementは段階的に有効化できる設定を用意すること。

## 必須テスト

詳細は`MONITORING_FOUNDATION_IMPLEMENTATION.md`の「必須テスト」に従う。最低限、以下を新規テストで証明すること。

- primary RPC失敗後にsecondaryだけで一貫したsnapshotを生成する。
- chain IDまたはUSDC検証が不正なproviderを拒否する。
- staleなcached priceの時刻を書き換えず、円評価を正常扱いしない。
- 未知のsnapshot versionを拒否し、legacy v0は明示的に変換する。
- Backend停止時、Dashboardは価格・配分・DeFi評価を返さない。
- Indexer再実行でledgerが重複しない。
- outgoing failed transactionのgasもreceiptどおり記録する。
- incoming transactionのgasを監視walletへ計上しない。
- 同一alertを連投せず、復旧を一度だけ通知する。
- rate limit超過時にtokenを漏らさず`429`を返す。

## 検証コマンド

依存関係をlockfileどおりに導入してから実行する。

```bash
cd agent
npm ci
npm run build
npm run test:v0

cd ../dashboard
npm ci
npm run lint
npm run build

cd ../contracts
forge fmt --check
forge build
forge test -vv
```

変更後は`git diff --check`も実行すること。Foundryが環境にない場合は、未実行を成功扱いせず、理由と未検証範囲を最終報告に明記すること。

## ドキュメント更新

実装と同時に以下を更新する。

- `.env.example`
- `agent/BASE_TREASURY.md`
- `deploy/gcp/README.md`
- APIまたはsnapshot schemaの説明
- Indexer providerの設定・権限・障害時動作
- alert閾値、Webhook、rate limit、deep healthの設定
- rollback手順

実在するtoken、Webhook、秘密URL、wallet secretをコミットしない。

## 完了時の報告形式

1. Phaseごとの実装概要とcommit
2. 変更した外部契約（環境変数、API DTO、Firestore document）
3. fail-closedになる障害条件
4. 実行したテストと結果
5. 未実行テストまたは残存リスク
6. デプロイ順序とrollback方法

指示書の項目を実装せずに残す場合は、黙って省略せず、技術的な理由、影響、次の具体作業を記載すること。
