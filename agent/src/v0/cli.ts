import { password as promptPassword } from "@inquirer/prompts";
import { formatEther } from "ethers";
import { formatJpyc, parseJpyc } from "./amounts.js";
import { loadConfig } from "./config.js";
import { TacSeedCore } from "./core.js";
import { EncryptedKeystoreWallet } from "./wallet-adapter.js";
import { verifyVault } from "./verification.js";
import { readReferenceApr } from "./market-data.js";

function option(name: string): string {
  const index = process.argv.indexOf(name);
  const value = process.argv[index + 1];
  if (index < 0 || !value || value.startsWith("--")) throw new Error(`Missing ${name}`);
  return value;
}

function printable(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(printable);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, printable(item)]));
  return value;
}

async function unlock(adapter: EncryptedKeystoreWallet) {
  const secret = await promptPassword({ message: "Keystore password", mask: "*" });
  try { return await adapter.unlock(secret); } finally { /* password reference leaves scope */ }
}

async function main() {
  const config = loadConfig();
  const core = new TacSeedCore(config);
  const walletAdapter = new EncryptedKeystoreWallet(config.keystorePath);
  const command = process.argv[2];

  try {
  switch (command) {
    case "verify-vault":
      console.log(JSON.stringify(printable(await verifyVault(core.provider)), null, 2));
      break;
    case "wallet:create": {
      const first = await promptPassword({ message: "New keystore password (12+ characters)", mask: "*" });
      const second = await promptPassword({ message: "Confirm password", mask: "*" });
      if (first !== second) throw new Error("Passwords do not match");
      console.log(JSON.stringify({ address: await walletAdapter.create(first), keystorePath: config.keystorePath }, null, 2));
      break;
    }
    case "portfolio": {
      await core.assertChain();
      const signer = await unlock(walletAdapter);
      const portfolio = await core.portfolioProvider.read(await signer.getAddress());
      const initialCapital = await core.ledger.initialCapital();
      const referenceApr = await readReferenceApr().catch((error: unknown) => ({ unavailable: error instanceof Error ? error.message : String(error) }));
      const returnPercent = initialCapital === 0n ? null : Number((portfolio.accountingNav - initialCapital) * 1_000_000n / initialCapital) / 10_000;
      console.log(JSON.stringify({
        blockNumber: portfolio.blockNumber,
        wallet: portfolio.wallet,
        liquidJpyc: formatJpyc(portfolio.liquidJpyc),
        vaultShares: formatJpyc(portfolio.vaultShares),
        vaultAssetsJpyc: formatJpyc(portfolio.vaultAssets),
        accountingNavJpyc: formatJpyc(portfolio.accountingNav),
        withdrawableNavJpyc: formatJpyc(portfolio.withdrawableNav),
        gasEth: formatEther(portfolio.gasWei),
        vaultRatioPercent: Number(portfolio.vaultRatioBps) / 100,
        allocation: printable(core.policy.allocation(portfolio)),
        initialCapitalJpyc: formatJpyc(initialCapital),
        netYieldJpyc: formatJpyc(portfolio.accountingNav - initialCapital),
        returnPercent,
        referenceApr,
      }, null, 2));
      break;
    }
    case "deposit": {
      const amount = parseJpyc(option("--amount"));
      const signer = await unlock(walletAdapter);
      console.log(JSON.stringify(printable(await core.deposit(signer, amount)), null, 2));
      break;
    }
    case "withdraw": {
      const amount = parseJpyc(option("--amount"));
      const signer = await unlock(walletAdapter);
      console.log(JSON.stringify(printable(await core.withdraw(signer, amount)), null, 2));
      break;
    }
    case "redeem": {
      const shares = parseJpyc(option("--shares"));
      const signer = await unlock(walletAdapter);
      console.log(JSON.stringify(printable(await core.redeem(signer, shares)), null, 2));
      break;
    }
    case "pause":
      console.log(JSON.stringify(await core.pauseStore.set(true, process.argv.slice(3).join(" ") || "manual emergency stop"), null, 2));
      break;
    case "resume":
      console.log(JSON.stringify(await core.pauseStore.set(false), null, 2));
      break;
    case "ledger:capital":
      await core.ledger.append({ type: "DEPOSIT_TO_FUND", amountJpyc: parseJpyc(option("--amount")).toString(), txHash: option("--tx-hash") });
      console.log("Initial capital entry recorded.");
      break;
    default:
      throw new Error("Usage: npm run tac:v0 -- <verify-vault|wallet:create|portfolio|deposit|withdraw|redeem|pause|resume|ledger:capital>");
  }
  } finally {
    core.provider.destroy();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
