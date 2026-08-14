# TAC Seed V0 運用ガイド

TAC Seed V0は、Ethereum Mainnet上のJPYCを少額でSecured Finance JPYC Yield Vaultへ預け、残高・引出可能額・実績損益を記録する実証用エージェントです。寄附、助成、FundOSのオンチェーン基金コントラクトはV0の対象外です。

## 固定された運用先

2026-08-11、Ethereum Mainnet block `25,732,129` で公開RPCから直接確認しました。

| 項目 | 確認値 |
|---|---|
| Chain | Ethereum Mainnet (`1`) |
| JPYC | `0xE7C3D8C9a439feDe00D2600032D5dB0Be71C3c29` |
| Vault | `0x7a6E3635694952dC00F6bA4d4AD1a7B892028789` (`yvJPYC`) |
| Vault API version | `3.0.4` |
| Vault実装 | `0xd8063123bba3b480569244ae66bfe72b6c84b00d` |
| Strategy | `0x6F6046e59501E484152d46045bA5eECf1Cab8935` |
| Strategy名 | `Secured Finance JPYC Lender` |
| Role manager | `0x1b07266e5752c7Fea2727dCd1c79aEF04A606598` |
| Accountant | `0x07bcE1E46F3B4f9cac74684974637C5DF455DD88` |

Vaultは45バイトのEIP-1167最小プロキシです。`asset()`はJPYC、VaultとStrategyの`isShutdown()`はいずれも`false`、既定withdraw queueに上記Strategyが含まれることを確認済みです。起動前にも`verify-vault`で同じ条件を再検証できます。

Yearn V3 Vault本体には権限によるstrategy・accountant・queue等の変更機能があります。つまり固定したVaultアドレスでも運用構成は管理者により変わり得ます。Yearn V3 coreの公開監査資料とbug bountyは存在しますが、Secured Finance JPYC Lender strategy固有の独立監査報告は今回確認できていません。監査済みと仮定せず、最大positionを損失上限として扱ってください。

## 構成

```text
TacSeedCore
├─ PortfolioProvider       オンチェーンNAV・maxWithdraw・Gas
├─ WalletAdapter
│  └─ EncryptedKeystoreWallet
├─ YieldAdapter
│  └─ SecuredFinanceYieldAdapter
├─ PolicyEngine            95%目標、90–98%許容帯
├─ RiskChecks              chain・Vault・position・1Tx・pause
└─ Ledger                  JSONLの監査記録
```

秘密鍵処理と運用先処理はCoreから分離されています。V0.1では `TransactionSigner` の実装としてローカルkeystoreとGoogle Cloud KMSを選択できます。KMSは数値のkey versionを固定し、HSM公開鍵からEthereum addressを導出します。秘密鍵materialは取得・保存しません。

## HSM署名と実行境界

署名可能な経路は `Transaction proposal → Security policy → verify-vault/bytecode hash → balance check → nonce check → eth_call/estimateGas → signer → broadcast` の順に固定します。Mainnet、固定JPYC/Vault、`approve`・`deposit`・`withdraw`・`redeem`だけを許可し、ETH value、任意recipient、未知selector、無制限approve、1回または1日1,000 JPYC超過を拒否します。Pause/RPC/Firestore/simulation/ABI/nonceの状態を確定できない場合はfail closedです。

```text
EXECUTION_MODE=disabled  # 既定。buildもsignもbroadcastもしない
EXECUTION_MODE=dry-run   # build・policy・simulationのみ。sign/broadcast禁止
EXECUTION_MODE=execute   # 別途人間の承認後のみ
```

KMS公開アドレスの確認:

```bash
npm run build
TAC_KMS_KEY_VERSION=projects/.../cryptoKeyVersions/1 npm run wallet:address
```

Cloud上のread-only APIとMCPは従来どおり署名コードへ接続せず、KMS署名IAMも付与しません。ローカルkeystore方式は開発・緊急移行試験用に残します。

## 初期設定

Node.js 20以上を用意します。

```bash
cd agent
npm ci
cp ../.env.example ../.env
```

`.env`を読み込む方法は利用環境に合わせてください。TAC Seed V0は`PRIVATE_KEY`が存在すると起動を拒否します。

最初にコントラクトを再確認します。

```bash
npm run tac:v0 -- verify-vault
```

## 専用Walletの作成

次の操作は新しいEthereum walletを生成します。既存ファイルがある場合は上書きしません。

```bash
npm run tac:v0 -- wallet:create
```

- passwordは12文字以上で、Password Manager等へ保存する
- passwordをkeystoreと同じ場所へ保存しない
- 生成先ディレクトリは`0700`、keystoreは`0600`
- `agent/secrets/`はGit対象外
- 復号は署名時のメモリ上だけで行い、平文秘密鍵を書き出さない

作成後に表示されるアドレスを、別の信頼できる画面でも照合してください。JPYCとGas用ETHを入れる前に、少額で送受信確認を行います。

### Recovery

JSON keystoreとpasswordの両方が必要です。keystoreを暗号化されたままオフライン媒体へ複製し、passwordは別経路で保管します。生成ツールはmnemonic/private keyを表示・保存しないため、別形式のrecovery seedが必要なら、実資金投入前に信頼できるオフライン手段で別walletを作成してkeystoreへ移行してください。復旧テストはネットワークから切り離した別端末で行い、同じアドレスになることを確認します。

## 安全停止と上限

既定値は次の通りです。

```text
AUTO_DEPOSIT_ENABLED=false
local pause=true（stateファイルがない場合も停止扱い）
max position=30,000 JPYC
max transaction=10,000 JPYC
minimum gas reserve=0.002 ETH
```

Depositには、`.env`の`TAC_AUTO_DEPOSIT_ENABLED=true`と次の解除操作の両方が必要です。

```bash
npm run tac:v0 -- resume
```

即時停止:

```bash
npm run tac:v0 -- pause "reason"
```

Pauseと`AUTO_DEPOSIT_ENABLED=false`は新規Depositだけを止めます。Withdraw/Redemptionは維持されます。

## 実資金を使う手順

一度に上限まで入れず、最小額で往復確認してください。

1. `verify-vault`が成功することを確認
2. Walletアドレスへ少量のETHとJPYCを送る
3. 資金移動のtx hashを初期元本として記録
4. `portfolio`でLiquid JPYCとGasを確認
5. Depositを有効化・pause解除
6. まず小額をDeposit
7. sharesとLedgerを確認
8. 一部をWithdrawし、同じWalletへのJPYC着金を確認
9. 問題がなければ総額10,000〜30,000 JPYCの範囲で段階的に増額

```bash
npm run tac:v0 -- ledger:capital --amount 1000 --tx-hash 0x...
npm run tac:v0 -- portfolio
npm run tac:v0 -- deposit --amount 1000
npm run tac:v0 -- withdraw --amount 100
npm run tac:v0 -- redeem --shares 10
```

Depositは`previewDeposit`、static simulation、gas estimationの後に実行します。JPYC allowanceはdeposit額と同額だけ設定し、処理後に残高を確認してゼロへ戻します。Withdraw/Redemptionのreceiverとownerは、コード内で署名Wallet自身に固定されています。

## NAV・利回り・Ledger

```text
Accounting NAV = Liquid JPYC + convertToAssets(Vault shares)
Withdrawable NAV = Liquid JPYC + maxWithdraw(wallet)
Liquid NAV = Liquid JPYC
Net Yield = Accounting NAV - Ledger上のInitial Capital
```

`portfolio`は上記とReturn %を表示します。Secured Finance APIのtrailing/forward APRも「参考値」として分離表示します。API APY/APRは会計やRiskChecksには使いません。

Ledgerは`agent/data/tac-seed-ledger.jsonl`に、`DEPOSIT_TO_FUND`、`VAULT_DEPOSIT`、`VAULT_WITHDRAW`、`YIELD`、`GAS`、将来用`GRANT`を追記できます。Vault操作ではtx hashとblock numberを保存します。JSONLは補助記録であり、最終的な残高はオンチェーン状態が正です。

## 実資金投入前チェック

- 専用Walletである
- keystore/passwordの復旧テスト済み
- Mainnet・JPYC・Vault・実装・Strategyの照合成功
- `npm run build`と`npm run test:v0`が成功
- Etherscanで各固定アドレスを人間が再確認
- 1,000 JPYC以下など、許容できる額でdeposit/withdrawを往復確認
- Strategy固有監査未確認、管理者変更、smart contract、JPYC、RPC、front-end/API各リスクを受容

V0は損失を防ぐ保証をしません。紛失しても生活や事業へ影響しない少額だけを使用してください。

標準クラウド/MCPは Base + USDC の読み取り専用です。V0 実行経路の位置づけは [`ROADMAP.md`](../ROADMAP.md) を参照してください。`EXECUTION_MODE=disabled` が既定のままである理由もそこにあります。
