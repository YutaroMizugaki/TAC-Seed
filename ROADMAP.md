# TAC Seed 開発方針

この文書は、ドキュメントの宣言ではなく **現行コードの到達点** から次の実装順を決めるためのものです。実装が変わったらこの文書を先に更新してください。

最終確認コミット: `c619123`（2026-08-12、live deposit confirmation）。

## 1. いま動いている製品はどれか

リポジトリには目的の違う系統が3つ同居しています。標準経路は1つだけです。

| 系統 | 主なコード | 標準経路か | 実際の到達点 |
|---|---|---|---|
| **Phase 0 Base Treasury** | `agent/src/base/`, `agent/src/cloud/`, `agent/src/mcp/`, `dashboard/` | **はい**（`TAC_TREASURY_MODE` 既定値 `base-usdc`） | Base 上の USDC 70% / ETH 30% を読み取り専用で監視。円換算、配分乖離、入金提案、APY 参考表示まで。署名・Swap・自動送金は持たない |
| **V0 JPYC Yield** | `agent/src/v0/`, `agent/src/execution/`, `agent/src/signers/` | いいえ（`legacy-jpyc` 明示時のみ） | Ethereum Mainnet の JPYC を Secured Finance Vault へ預ける実行経路。HSM signer と dry-run CLI はあるが、`EXECUTION_MODE` 既定は `disabled`。災害復旧記録時点の残高は 0 |
| **FundOS** | `contracts/src/`, `agent/src/run.ts` | いいえ | JPYC 基金コントラクト（保全元本 / 助成予算 / 解散）。テストは厚いが Dashboard / MCP / Cloud Run には接続されていない。`contracts/README.md` は Foundry 雛形のまま |

ルート README はまだ FundOS を主製品として書いていますが、Cloud Run・Vercel・MCP の既定値は Base Treasury です。今後の実装判断は **Phase 0 を正** とし、他2系統は互換または将来レイヤーとして扱います。

## 2. Phase 0 がコード上すでに保証していること

これ以上の機能追加より先に、次の境界を壊さないこと。

- Cloud Run / MCP / Vercel に Signer・keystore・KMS 署名権限を置かない（`deploy/gcp/README.md`, `agent/src/cloud/server.ts`）
- MCP は portfolio / transactions / system / no-sell 配分提案のみ。deposit / withdraw / pause ツールは存在しない（`agent/src/mcp/server.ts`）
- USDC アドレスは Base canonical `0x833589…2913` に固定。設定での上書きは拒否（`agent/src/base/config.ts`）
- 価格取得失敗時に古いレートを正常値として扱わない。オンチェーン残高は価格より優先（`agent/src/base/read-service.ts`）
- 入金 QR は API ウォレットと設定アドレスが一致しない限り出さない（`dashboard/app/deposit/page.tsx`）
- DeFi / BTC は型レベルで `enabled: false`。10万円は表示ゲートであり、実装スイッチではない（`agent/src/base/treasury-service.ts`, `agent/src/base/defi-opportunities.ts`）
- ノンセル・リバランスは提案のみ。`executionEnabled: false` が固定（`agent/src/base/non-sell-rebalance.ts`）

## 3. コードが示す未完成点

「次の Phase」に進む前に、現行 Phase 0 の運用ループが閉じていません。

### 3.1 監視は残高中心で、取引履歴が正になっていない

- Base のガス記録は `npm run tac:base -- gas:record` の手動追記だけ（`agent/src/base/cli.ts`）
- `BASE_TREASURY.md` もオンチェーン履歴の自動インデックスを Phase 0 対象外としている
- Dashboard の Transactions は Firestore ledger の最新50件。フォールバック時は空配列（`dashboard/lib/direct-base.ts`）
- Ledger 型は JPYC 時代の `DEPOSIT_TO_FUND` / `VAULT_*` / `GRANT` が残ったまま USDC を後付けしている（`agent/src/v0/ledger.ts`）
- そのため Phase 0 には **初期元本・実現損益・費用率の監査可能な時系列** がない。表示中の `costRatioBps` は手動 GAS 行に依存する

### 3.2 10万円ゲートの先が「候補表示」で止まっている

`DefiOpportunityService` は Aave V3 の on-chain `liquidityRate` と Morpho Steakhouse Prime USDC vault の 30日 net APY を読むだけです。

- `enabled` は戻り値型ごと `false`
- Risk Score は Aave `80` / Morpho `65` の定数。オンチェーンパラメータから計算していない
- Morpho はプロトコル全体ではなく **特定 vault アドレス1件**
- `DefiOpportunityService` にテストがない
- BTC はスナップショットのフラグだけで、発行体・コントラクト・償還構造の検証コードがない

総資産が 10万円を超えても、コードは何も有効化しません。これは正しい fail-closed です。次の実装は「APY を出すこと」ではなく **人間が署名する提案の生成** です。

### 3.3 実行スタックは Base に使えない

HSM / Security Policy / Execution Engine は Ethereum Mainnet 専用です。

- `GoogleKmsSigner` は `tx.chainId !== 1n` を拒否する（`agent/src/signers/google-kms-signer.ts`）
- `ExecutionSecurityPolicy` は JPYC approve と Secured Finance Vault の deposit / withdraw / redeem だけを許可する（`agent/src/execution/security-policy.ts`）
- 災害復旧ドキュメントの HSM アドレスは Ethereum 用。Phase 0 の Base wallet とは別系統

Base の実操作は MetaMask / Rabby 前提です（`agent/BASE_TREASURY.md`）。Ethereum HSM を Base に流用する実装は行いません。

### 3.4 同一ロジックが二重化している

| 機能 | 実装 A | 実装 B | ずれ |
|---|---|---|---|
| スナップショット計算 | `agent/src/base/treasury-service.ts` | `dashboard/lib/direct-base.ts` | フォールバック側は費用を常に 0、配分目標を 7000/3000 にハードコード |
| ノンセル配分 | `agent/src/base/non-sell-rebalance.ts`（bigint） | `dashboard/app/deposit-rebalance.tsx`（`Number`） | 小数・丸めで MCP と Dashboard が食い違える |
| 価格取得 | `agent/src/base/price-provider.ts` | `dashboard/lib/direct-base.ts` の Coinbase 呼び出し | タイムアウトとエラー文言が別 |

読み取り専用フォールバックは残すべきですが、計算核は agent 側を単一の正にして Dashboard は再利用する必要があります。

### 3.5 製品の顔が分裂している

- 入金ページは Overview に出ない **ethJPYC（Ethereum Mainnet）** ルートを出している（`dashboard/app/deposit/page.tsx`）
- MCP の system resource 説明文は「verified vault configuration」のまま（`agent/src/mcp/server.ts`）
- Cloud Run は `base-usdc` でも起動時に V0 の `loadConfig()` を読む（`agent/src/cloud/server.ts`）
- ルート README の主文は FundOS。運用中の Dashboard タイトルは TAC Seed
- GitHub Issues は空。開発は PR 駆動で、完了条件がリポジトリに残っていない
- agent / dashboard 向け CI がない（`.github/workflows` は OpenZeppelin 配下のみ）

## 4. これからやること（この順で）

機能追加より、監視を信頼できる会計にすることが先です。DeFi 有効化は Phase 0 の運用ループが閉じてからにします。

### Now — Phase 0 を閉じる

読み取り専用のまま、次を完了条件にします。

1. **製品の正を README に合わせる**  
   標準は Base + USDC Treasury。FundOS と JPYC Vault は互換 / 将来レイヤーと明記する。
2. **Base 入出金とガスをオンチェーンから記録する**  
   手動 `gas:record` に依存せず、wallet の USDC Transfer / native ETH tx を ledger へ起こす。最終残高は引き続きオンチェーンを正とする。
3. **初期元本と円建て PnL を Base に持たせる**  
   V0 の `DEPOSIT_TO_FUND` 相当を USDC/ETH 入金に用意し、`totalValueJpy - initialCapitalJpy` を Dashboard / MCP に出す。
4. **計算核の単一化**  
   スナップショットとノンセル配分を agent の bigint 実装に寄せ、Dashboard の `Number` 再実装とフォールバックのハードコード目標をやめる。
5. **LOW_GAS / OUT_OF_BAND / STALE を人間が気づけるようにする**  
   いま Scheduler は JSON ログを書くだけ（`agent/src/cloud/server.ts` の `/internal/monitor`）。固定費を増やさない範囲で、少なくとも失敗が沈黙しない経路を足す。
6. **テストと CI**  
   欠ける `DefiOpportunityService`、treasury スナップショット算術、Dashboard の配分計算をテストし、agent `test:v0` と dashboard `lint` を GitHub Actions で回す。
7. **入金面の範囲を Overview と揃える**  
   ethJPYC ルートは legacy モードか明示的な警告付きの別セクションへ移す。標準 QR は Base USDC / Base ETH のみ。

完了の目安: 人間が MetaMask で少額入金したあと、Dashboard が残高・費用・元本・配分を **手動 ledger なしで** 再現できる。

### Next — 10万円到達後の「提案」だけを足す

資金投入実装ではありません。Cloud は read-only のままです。

1. Aave V3 USDC supply と、固定した Morpho vault 1件について、**人間が wallet で署名する calldata 提案** を MCP / Dashboard に出す。
2. 新しい Base 用 Security Policy を別モジュールで書く。許可は supply / withdraw 相当の selector、receiver=運用 wallet、ETH value=0、無制限 approve 禁止。Ethereum の `ExecutionSecurityPolicy` は再利用しない。
3. Risk Score を定数から、TVL・オラクル・curator / 停止状態など観測可能な値へ置き換える。外部格付けとは呼ばない。
4. BTC は名称で決めない。`BASE_TREASURY.md` のとおり公式発行体・コントラクト・償還を検証してから cbBTC か WBTC を **1アドレスに固定** する。検証前に UI の「有効」へ進めない。

実行手段は当面 **人間の wallet** です。Base 用 HSM が必要なら Ethereum キーとは別の key version・別 IAM・別 Security Policy として新設します。既存 `tac-seed-executor` に Base 署名を足しません。

### Later — FundOS は「助成の受け皿」として残す

FundOS コントラクト自体は Phase 1 + 限定 Phase 2（運用益の会計振替、解散）まで実装済みで、テストも網羅的です（`contracts/test/FundOS.t.sol`）。欠けているのは製品接続です。

- TAC Seed の Base USDC 運用益を、FundOS の `accountingSurplus` → `availableGrantBudget` に載せる経路は **存在しない**
- チェーンも資産も違う（Base USDC vs 基金側 JPYC）
- デプロイ、監査、Safe / Timelock、法務が README の「実資金を入れる前」条件のまま未着手
- `agent/src/run.ts` の FundOS monitor は Dashboard に出ていない

FundOS を次のスプリントの主対象にしないでください。TAC Seed 側で実現益の証憑（tx hash, evidenceHash）が残るようになってから、ブリッジと会計接続を設計します。監査前の Mainnet デプロイは行いません。

V0 JPYC Vault 経路は、Base Phase 0 が安定し、かつ Vault / Strategy の独立監査状況を再確認するまで **実行を disabled のまま** にします。HSM dry-run 以上の自動化は、空残高の復旧記録（`deploy/gcp/DISASTER_RECOVERY.md`）を更新したあとに限ります。

## 5. やらないこと

コードがすでに拒否しているか、境界を壊すため、次は実装しません。

- Cloud Run / MCP / Vercel への Signer、seed、keystore、KMS `signerVerifier`
- `enabled: false` を外しての Aave / Morpho 自動入金
- 売却・Swap によるリバランス（ノンセル原則の撤回）
- Ethereum HSM signer の chainId 制限解除による Base 流用
- 10万円未満での DeFi / BTC 枠の実運用
- FundOS と TAC Seed 実行経路の性急な統合
- 候補プロトコルの横展開（2件の観測が信頼できるまで増やさない）
- 固定費を増やす常時起動サービス（`COST_REPORT.md` の ¥0 前提を壊すもの）

## 6. 判断ルール

新しい PR は、次のどれかに属する必要があります。

1. Phase 0 の監視・会計・テストを、読み取り専用のまま強くする
2. 10万円ゲート後の **提案**（実行しない）を、許可リスト付きで足す
3. 境界を文書と型で固定する（この ROADMAP の更新を含む）

「便利そう」や「APY が見えるから預ける」は理由になりません。実行系を足す PR は、対象チェーン・許可 selector・日次上限・失敗時 fail-closed・人間承認手順を同じ PR で示してください。
