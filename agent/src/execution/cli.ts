import { formatUnits, getAddress } from "ethers";
import { GoogleKmsSigner } from "../signers/google-kms-signer.js";
import { loadConfig } from "../v0/config.js";
import { JPYC_DECIMALS, JPYC_ADDRESS, TAC_CHAIN_ID, VAULT_ADDRESS } from "../v0/constants.js";
import { TacSeedCore } from "../v0/core.js";
import { buildDryRunProposal, type DryRunOperation } from "./proposals.js";

function usage(): never {
  throw new Error("Usage: npm run tac:execute -- dry-run <approve|deposit|withdraw> --amount <JPYC>");
}

export function parseDryRunArgs(args: string[]): { operation: DryRunOperation; amount: string } {
  if (args[0] !== "dry-run") usage();
  const operation = args[1];
  if (operation !== "approve" && operation !== "deposit" && operation !== "withdraw") usage();
  const amountIndex = args.indexOf("--amount");
  const amount = amountIndex >= 0 ? args[amountIndex + 1] : undefined;
  if (!amount || args.length !== 4 || amountIndex !== 2) usage();
  return { operation, amount };
}

export function assertDryRunConfig(config: ReturnType<typeof loadConfig>): void {
  if (config.executionMode !== "dry-run") throw new Error("Safety stop: EXECUTION_MODE must be dry-run");
  if (config.signerBackend !== "google-kms" || !config.kmsKeyVersion) {
    throw new Error("Safety stop: TAC_SIGNER_BACKEND=google-kms and TAC_KMS_KEY_VERSION are required");
  }
  const operational = config.monitoredWallets.find((wallet) => wallet.role === "operational")?.address;
  if (!config.walletAddress || !operational || getAddress(config.walletAddress) !== getAddress(operational)) {
    throw new Error("Safety stop: TAC_WALLET_ADDRESS must be the monitored operational wallet");
  }
}

async function main(): Promise<void> {
  const command = parseDryRunArgs(process.argv.slice(2));
  const config = loadConfig();
  assertDryRunConfig(config);

  const signer = new GoogleKmsSigner(config.kmsKeyVersion!);
  const signerAddress = getAddress(await signer.getAddress());
  if (signerAddress !== getAddress(config.walletAddress!)) throw new Error("Safety stop: HSM signer does not match the operational wallet");

  const proposal = buildDryRunProposal(command.operation, command.amount, signerAddress);
  console.log(JSON.stringify({
    mode: "dry-run",
    broadcast: false,
    signing: false,
    chainId: Number(TAC_CHAIN_ID),
    operation: command.operation,
    amountJpyc: formatUnits(proposal.amountJpyc, JPYC_DECIMALS),
    signer: signerAddress,
    target: proposal.transaction.to,
    jpyc: JPYC_ADDRESS,
    vault: VAULT_ADDRESS,
  }, null, 2));

  const result = await new TacSeedCore(config).createGoogleKmsExecutor().execute(proposal);
  console.log(JSON.stringify({ ...result, gasLimit: result.gasLimit.toString(), broadcast: false, signing: false }, null, 2));
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(JSON.stringify({ status: "blocked", broadcast: false, signing: false, reason: message }, null, 2));
  process.exitCode = 1;
});
