# TAC Seed read-only MCP

TAC SeedのMCPサーバーは、AIクライアントからBase Treasuryの運用状況を確認するための読み取り専用インターフェースです。

## 公開する機能

Resources:

- `tac-seed://portfolio/current`
- `tac-seed://transactions/recent`
- `tac-seed://system/status`

Tools:

- `calculate_deposit_allocation`（円の入金予定額から、売却なしのUSDC/ETH推奨配分を計算）
- `get_portfolio`
- `list_transactions`（1〜100件）
- `get_system_status`

すべてread-onlyとして宣言されています。`calculate_deposit_allocation`も提案を返すだけで、購入やSwapは実行しません。秘密鍵、keystore、ウォレットパスワードは読み込みません。署名、deposit、withdraw、redeem、pause、resumeはMCPに存在しません。

## Cloud Run / Streamable HTTP

既存APIと同じ32文字以上のBearer tokenで、次のエンドポイントへ接続します。

```text
POST https://<cloud-run-host>/mcp
Authorization: Bearer <TAC_READ_API_TOKEN>
Content-Type: application/json
```

ブラウザ由来のMCPクライアントを許可する場合だけ、送信される正確なOriginをカンマ区切りで指定します。

```text
TAC_MCP_ALLOWED_ORIGINS=https://chatgpt.com
```

Originヘッダーがないサーバー間・CLI接続は利用できます。Originヘッダーがある場合、許可リストにない値は403になります。Cloud Runを公開設定にしても、`/mcp`はBearer tokenなしでは利用できません。

## ローカル / stdio

先にビルドし、公開ウォレットアドレスなど既存のread-only環境変数を設定します。

```bash
cd agent
npm run build
TAC_TREASURY_MODE=base-usdc \
TAC_BASE_WALLET_ADDRESS=0x... \
TAC_BASE_RPC_URL=https://mainnet.base.org \
npm run mcp
```

MCPクライアントの設定例:

```json
{
  "mcpServers": {
    "tac-seed": {
      "command": "node",
      "args": ["/absolute/path/to/TAC-Seed/agent/dist/mcp/stdio.js"],
      "env": {
        "TAC_TREASURY_MODE": "base-usdc",
        "TAC_BASE_WALLET_ADDRESS": "0x...",
        "TAC_BASE_RPC_URL": "https://mainnet.base.org"
      }
    }
  }
}
```

ローカルstdioにも秘密鍵やウォレットパスワードは設定しないでください。
