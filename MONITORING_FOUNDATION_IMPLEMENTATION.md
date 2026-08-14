# 信頼できる監視基盤の実装指示書

## 1. 目的

TAC Seed Phase 0（Base Mainnet上のUSDC/ETH財務監視）について、外部サービスの障害やデータの陳腐化が発生しても、利用者が古い値や未検証の値を正常値と誤認しない監視基盤を完成させる。

本指示書の対象は読み取り、記録、通知に限定する。署名、送金、Swap、DeFiへの預け入れ、自動リバランスは実装しない。Cloud API、MCP、Dashboardへ秘密鍵またはKMS署名権限を追加してはならない。

## 2. 現状と解決すべき問題

- Backendは単一の`TAC_BASE_RPC_URL`に依存している。
- BackendはBase chain IDとUSDCのcode・decimals・symbolを検証するが、Dashboardの直接フォールバックは同等の検証を行わない。
- Coinbase価格には取得時刻が付くが、キャッシュ価格をいつまで利用できるかが仕様化されていない。
- ガス代はCLIによる手動記録であり、台帳の完全性を保証できない。
- Firestoreスナップショットに明示的なスキーマバージョンがない。
- リスク状態は画面に表示されるだけで、状態変化の通知経路がない。
- APIにレート制限がなく、運用メトリクスも限定的なログだけである。
- `agent/src/base/treasury-service.ts`と`dashboard/lib/direct-base.ts`に価格・配分・リスク判定が重複しており、仕様が乖離し得る。

## 3. 必須の設計原則

1. **Fail closed:** chain、対象資産、価格鮮度を検証できない場合は正常扱いしない。
2. **残高と評価額を分離:** オンチェーン残高を取得できても価格を検証できなければ、残高だけを表示し、円評価・配分判定を`UNKNOWN`にする。
3. **出所を明示:** 値ごとにprovider、観測時刻、block number、キャッシュ利用有無を追跡できるようにする。
4. **読み取りと実行を分離:** 本対応を理由として監視サービスへSignerを追加しない。
5. **単一の判定ロジック:** 円換算、配分、リスク判定はBackendを正とする。Dashboardへ同じ業務ロジックを複製しない。
6. **段階的リリース:** 各段階を独立してデプロイ可能にし、通知とIndexerは初期状態でdry-runまたは無効にできるようにする。
7. **秘密情報をログへ出さない:** API token、Webhook URL、外部Indexer token、RPC URLのcredential部分を記録しない。

## 4. 採用するアーキテクチャ判断

### 4.1 Dashboardフォールバック

直接フォールバックは「ライブ残高の緊急表示」に限定する。

- 許可する値:
  - Base block number
  - ETH残高
  - canonical USDC残高
- 表示してはならない値:
  - 円換算額
  - 配分比率と70/30判定
  - DeFi候補とRisk Score
  - ガス累計
  - 正常を意味する総合risk
- フォールバック結果には必ず`degraded: true`、`risk: "BACKEND_UNAVAILABLE"`、`pricing: null`を付ける。
- Dashboardには「Backend未検証の緊急残高」であることを明示する。
- フォールバックでも`eth_chainId === 8453`を検証する。
- USDCアドレスは固定し、`eth_getCode`、`decimals()`、`symbol()`を検証する。いずれかが検証できなければUSDC残高も表示しない。

業務ロジックを共有npm packageへ切り出す対応は本指示書の後続候補とする。現段階ではBackendを唯一の評価主体にする方が、ビルドとデプロイ境界を増やさず安全である。

### 4.2 RPC冗長化

`TAC_BASE_RPC_URLS`をカンマ区切りの優先順位付きURLとして追加し、既存の`TAC_BASE_RPC_URL`は後方互換の単一URLとして扱う。

- 起動時に空要素、重複URL、HTTP(S)以外を拒否する。
- providerごとにBase chain IDを検証する。
- リクエスト単位で順次failoverし、失敗providerには短時間のcircuit breakerを適用する。
- 同じスナップショット内のblock number、ETH、USDCは可能な限り同一provider・同一block tagから取得する。
- provider切替時は処理全体を再試行し、異なるblockの値を無言で合成しない。
- 応答には使用したproviderの安全な識別子を含める。完全なURLは返さない。
- 全provider失敗時のみ、walletが一致し鮮度条件を満たすキャッシュへフォールバックする。

初期実装は多数決ではなく優先順位付きfailoverとする。複数RPCの値を合成するquorum判定は、再編成やprovider間のblock差を扱う追加仕様なしに導入しない。

### 4.3 価格鮮度

価格データには以下を必須とする。

```ts
type PriceObservation = {
  ethJpy: string;
  usdcJpy: string;
  source: string;
  observedAt: string;
  fetchedAt: string;
  ageSeconds: number;
  stale: boolean;
};
```

- `observedAt`: 情報源が価格時刻を返す場合はその時刻。返さない場合は取得完了時刻。
- `fetchedAt`: Agentが取得を完了した時刻。
- `TAC_PRICE_MAX_AGE_SECONDS`: 許容価格年齢。デフォルトは900秒。
- 未来時刻、形式不正、最大許容年齢超過を拒否する。
- キャッシュ価格を使う場合も元の`observedAt`を保持し、現在時刻へ更新してはならない。
- stale価格では円評価、配分、DeFi比較を正常値として返さない。
- stale時のriskは`PRICING_STALE`、取得不能時は`PRICING_UNAVAILABLE`とする。

### 4.4 Base取引Indexer

標準JSON-RPCだけでは任意EOAの完全な取引履歴を効率的に列挙できない。そのため、履歴取得を`BaseTransactionSource` interfaceの背後へ分離し、履歴Indexer APIを一次情報、Base RPC receiptを検証情報として利用する。

必須動作:

- 対象wallet、chain ID 8453、取得範囲、cursorを明示する。
- USDC Transfer、native ETH transfer、contract callを正規化する。
- 対象walletがsenderの取引について、RPCからreceiptを取得して以下を計算する。
  - `gasCostWei = gasUsed * effectiveGasPrice`
  - transaction hash
  - block number / block hash
  - status
- 受信取引のガス代をwallet負担として計上しない。
- `(chainId, txHash, ledgerType)`で冪等にupsertする。
- 最終処理blockとblock hashをcheckpointとして保存する。
- 短い再編成に備え、毎回一定blockを巻き戻して再検証する。
- cursor更新は台帳保存の成功後に行う。
- API token未設定時はIndexerを無効化し、現在の読み取りAPIを停止させない。
- 外部Indexerの値だけでガス代を確定せず、receipt不一致または取得不能を`UNVERIFIED`として通知対象にする。

履歴providerの具体製品は設定で交換可能にする。provider固有レスポンスを`ledger`やAPI型へ漏らしてはならない。

### 4.5 スナップショットのバージョン

新規スナップショットへ`schemaVersion: 1`を追加する。

```ts
type SnapshotEnvelope<T> = {
  schemaVersion: 1;
  generatedAt: string;
  data: T;
  provenance: {
    chainId: 8453;
    blockNumber: number;
    blockHash?: string;
    rpcProvider: string;
    priceSource?: string;
    cached: boolean;
  };
};
```

- Firestoreの読み書き境界でschemaを検証する。
- 未知の将来versionは推測して読まず、明示的なエラーにする。
- 既存のversionなしdocumentはlegacy v0として読み取り、v1へ変換するadapterを一時的に用意する。
- legacy adapterの利用は構造化ログへ記録する。
- APIとMCPは同じenvelopeまたは同一のversion付きDTOを使用する。
- Dashboardはversionを検証し、未対応versionで誤表示せずUnavailable表示にする。

## 5. 通知仕様

### 5.1 通知対象

| event | 発火条件 | severity | 復旧通知 |
|---|---|---:|---|
| `LOW_GAS` | ETH残高が`minGasWei`未満 | warning | 必須 |
| `PRICING_UNAVAILABLE` | 全価格provider失敗 | warning | 必須 |
| `PRICING_STALE` | 価格年齢が上限超過 | warning | 必須 |
| `BALANCE_CHANGE_HIGH` | 前回確定値から設定閾値以上の増減 | warning | 不要 |
| `SNAPSHOT_STALE` | 最終成功snapshotが設定時間を超過 | critical | 必須 |
| `RPC_ALL_FAILED` | 全RPC provider失敗 | critical | 必須 |
| `INDEXER_LAGGING` | Indexer checkpointが許容block差を超過 | warning | 必須 |
| `CHAIN_OR_ASSET_MISMATCH` | chain IDまたはUSDC検証失敗 | critical | 必須 |

残高急変は絶対額と割合の両条件を設定可能にし、ゼロ除算と初回snapshotを通知対象外にする。初期値は環境変数で明示し、コード内に資金規模を推測した閾値を埋め込まない。

### 5.2 配信と重複抑止

- すべての通知イベントを構造化ログとして出力する。
- 任意のWebhook通知を`TAC_ALERT_WEBHOOK_URL`で有効化できるようにする。
- 同一event・wallet・状態についてcooldownを設ける。
- 正常から異常、異常から正常への遷移を保存し、毎時同じ通知を送らない。
- Webhook失敗でsnapshot保存やAPI応答を失敗させない。
- 通知本文に秘密値、完全なRPC URL、Bearer tokenを含めない。

## 6. APIレート制限

- `/healthz`は緩いIP単位制限を適用する。
- `/api/v1/*`と`/mcp`は認証成功後、token fingerprint単位で制限する。
- 認証失敗リクエストにはIP単位の厳しい制限を適用する。
- `/internal/monitor`はGoogle OIDC認証を維持し、Scheduler identity単位で制限する。
- 超過時は`429`、`Retry-After`、JSONエラーを返す。
- token本体をキーやログに使わず、秘密付きhashまたは非可逆fingerprintを利用する。
- メモリ内実装の場合はCloud Runの`max=1`を前提とする制約を文書化する。将来複数instance化する場合はFirestore/Redis等の共有backendへ交換できるinterfaceにする。
- リクエストbody上限1 MiB、既存timeout、Origin検証を維持する。

## 7. 構造化メトリクス

追加の有料基盤を必須にせず、Cloud Loggingからlogs-based metricsを作成できるJSONイベントを標準とする。

共通フィールド:

```json
{
  "event": "http_request",
  "severity": "INFO",
  "timestamp": "ISO-8601",
  "requestId": "random-id",
  "route": "/api/v1/portfolio",
  "method": "GET",
  "status": 200,
  "durationMs": 42,
  "treasuryMode": "base-usdc"
}
```

必須メトリクスイベント:

- HTTP request count / status / latency
- RPC試行数、provider別成功・失敗、failover回数
- 価格取得成功・失敗・ageSeconds
- snapshot生成成功・失敗・キャッシュ利用・年齢
- Indexer処理件数・checkpoint・lag・receipt検証失敗
- 通知発火・抑止・配信成功・失敗
- rate limit超過数

walletは必要な場合のみchecksum addressを記録する。Authorization header、query中のtoken、例外stackに含まれるcredentialは除去する。エラーは`errorType`と安全な`errorCode`を基本とし、外部レスポンス本文をそのままログへ出さない。

## 8. 実装フェーズ

### Phase A: データ契約とDashboard縮退

対象:

- `agent/src/base/treasury-service.ts`
- `agent/src/base/read-service.ts`
- `agent/src/v0/firestore-stores.ts`
- `dashboard/lib/api.ts`
- `dashboard/lib/direct-base.ts`
- Dashboard各ページ

作業:

1. schemaVersionとprovenanceを導入する。
2. 価格鮮度と新しいrisk状態を型へ追加する。
3. Dashboard直接フォールバックを残高限定にする。
4. Dashboardにdegraded/stale表示を追加する。
5. legacy snapshot readerを追加する。

完了条件:

- Backend停止中に円評価・正常risk・DeFi評価がフォールバック表示されない。
- 未対応schemaVersionをUnavailableとして扱う。
- キャッシュ価格の時刻が更新されず、期限超過時に`PRICING_STALE`となる。

### Phase B: RPC冗長化

対象:

- `agent/src/base/config.ts`
- 新規`agent/src/base/rpc-provider.ts`
- `agent/src/base/treasury-service.ts`
- `dashboard/lib/direct-base.ts`
- `.env.example`
- `agent/BASE_TREASURY.md`

作業:

1. URL一覧の設定検証を追加する。
2. provider health、failover、circuit breakerを実装する。
3. chain IDとasset検証をproviderごとに実行する。
4. Dashboard緊急残高にもchain/asset検証を追加する。

完了条件:

- primary RPC停止時にsecondaryへ切り替わる。
- chain ID不一致providerを利用しない。
- providerをまたいだ不整合snapshotを生成しない。
- 全provider失敗時は明示的にstaleまたはunavailableとなる。

### Phase C: 自動Indexer

対象:

- 新規`agent/src/base/transaction-source.ts`
- 新規`agent/src/base/transaction-indexer.ts`
- `agent/src/v0/ledger.ts`
- `agent/src/v0/firestore-stores.ts`
- `agent/src/cloud/server.ts`
- `.env.example`

作業:

1. provider非依存の履歴型とadapterを作る。
2. receipt検証とgas計算を実装する。
3. 冪等upsertとcheckpointを追加する。
4. Scheduler処理にIndexerを接続する。
5. 手動`gas:record`には`source: "manual"`を付け、重複検出を行う。

完了条件:

- 同一区間を再処理しても台帳が重複しない。
- outgoing成功取引のガス代がreceiptと一致する。
- failed transactionのガス代も記録される。
- 受信取引のガス代を運用walletへ計上しない。
- 再編成、途中失敗、cursor破損のテストがある。

### Phase D: 通知、レート制限、メトリクス

対象:

- 新規`agent/src/monitoring/alerts.ts`
- 新規`agent/src/monitoring/metrics.ts`
- 新規`agent/src/cloud/rate-limit.ts`
- `agent/src/cloud/server.ts`
- `deploy/gcp/README.md`

作業:

1. 状態遷移ベースの通知判定と保存を実装する。
2. Webhook adapterを追加する。
3. route別rate limitを追加する。
4. HTTP/RPC/price/snapshot/indexerの構造化イベントを統一する。
5. Cloud Monitoringのlogs-based metricとalert policy作成手順を追記する。

完了条件:

- 同一障害の通知が連続送信されない。
- 復旧通知が一度だけ送られる。
- Webhook停止中もsnapshot処理が成功する。
- 制限超過時に`429`と`Retry-After`が返る。
- tokenやcredentialがログへ出ない。

## 9. 必須テスト

### Unit

- RPC URL設定、順次failover、circuit breaker、chain mismatch
- price timestampの正常、未来、期限切れ、cache保持
- snapshot v0→v1変換、未知version拒否
- 残高急変の絶対額・割合・初回処理
- 通知cooldownと復旧
- rate limitのroute/key/429
- receiptからのgas計算、incoming除外、重複排除

### Integration

- Primary RPC障害からSecondary成功までのportfolio応答
- Firestore emulatorでsnapshot migrationとIndexer checkpoint
- Scheduler再実行時の冪等性
- API token、Scheduler OIDC、MCP Origin、rate limitの組合せ
- Backend障害時のDashboard残高限定フォールバック

### Dashboard

- degraded banner
- stale/unavailable価格で金額・配分を表示しないこと
- wallet mismatch時に入金QRを停止する既存挙動
- 未対応schemaVersionのUnavailable表示

### 回帰

```bash
cd agent
npm run build
npm run test:v0

cd ../dashboard
npm run lint
npm run build

cd ../contracts
forge fmt --check
forge build
forge test -vv
```

## 10. ロールアウトと停止条件

1. schema readerを先にデプロイし、writerのv1切替は後に行う。
2. RPC冗長化はsecondaryを設定した状態で、切替イベントのみ監視する。
3. Indexerはshadow modeで既存手動台帳と比較してから書き込みを有効化する。
4. 通知はログのみで誤検知率を確認後、Webhookを有効化する。
5. rate limitは観測モードで閾値を調整後、`429`を有効化する。

以下の場合は当該機能を停止し、読み取り専用の既存経路へ戻す。

- chain IDまたはcanonical USDCを検証できない。
- RPC間で許容不能なblock不整合が継続する。
- Indexerが重複・欠損・誤ったgas帰属を生成する。
- schema移行で旧snapshotを読めない。
- rate limitがSchedulerまたはDashboardの正常通信を遮断する。
- ログまたは通知にsecretが含まれる。

## 11. 完了の定義

- 単一RPC、価格API、Indexer、Webhookのいずれか一つが停止しても、誤った正常値を返さない。
- すべてのportfolio応答についてchain、block、価格時刻、cache利用、schema versionを説明できる。
- Baseの送信取引とガス代が自動かつ冪等に記録され、receiptで検証される。
- `LOW_GAS`、価格停止、残高急変、snapshot stale、RPC全停止、Indexer遅延が通知可能である。
- API濫用を制限しつつ、Dashboard、MCP、Schedulerの正常通信を維持する。
- DashboardにBackendの評価ロジックを複製せず、障害時は残高限定の縮退表示になる。
- Agent、Dashboard、Contractsの既存回帰テストを通過する。
