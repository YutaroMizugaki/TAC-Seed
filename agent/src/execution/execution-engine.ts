import { getAddress, type JsonRpcProvider, type TransactionRequest } from "ethers";
import type { TransactionSigner } from "../signers/transaction-signer.js";
import type { PortfolioProvider } from "../v0/portfolio-provider.js";
import { verifyVault } from "../v0/verification.js";
import type { ExecutionAudit, ExecutionAuditStore } from "./audit-store.js";
import { TransactionNonceManager } from "./nonce-manager.js";
import { ExecutionSecurityPolicy, type TransactionProposal } from "./security-policy.js";

export type ExecutionMode = "disabled" | "dry-run" | "execute";
export type ExecutionLimits = { maxGasLimit: bigint; maxGasPriceWei: bigint; minGasWei: bigint };

export class SecureTransactionExecutor {
  constructor(
    private readonly provider: JsonRpcProvider,
    private readonly signer: TransactionSigner,
    private readonly policy: ExecutionSecurityPolicy,
    private readonly audit: ExecutionAuditStore,
    private readonly portfolio: PortfolioProvider,
    private readonly mode: ExecutionMode,
    private readonly limits: ExecutionLimits,
    private readonly expectedAddress?: string,
    private readonly contractVerifier: (provider: JsonRpcProvider) => Promise<unknown> = verifyVault,
  ) {}

  async execute(proposal: TransactionProposal): Promise<{ status: "dry-run" | "broadcast"; txHash?: string; gasLimit: bigint }> {
    if (this.mode === "disabled") throw new Error("Transaction execution is disabled");
    const wallet = getAddress(await this.signer.getAddress());
    if (this.expectedAddress && wallet !== getAddress(this.expectedAddress)) throw new Error("Signer address changed from TAC_WALLET_ADDRESS");
    const auditBase = (): Omit<ExecutionAudit, "policyResult" | "simulationResult" | "status"> => ({
      timestamp: new Date().toISOString(), walletAddress: wallet, target: String(proposal.transaction.to ?? ""),
      function: proposal.operation, amountJpyc: proposal.amountJpyc.toString(),
    });
    try {
      await this.contractVerifier(this.provider);
      await this.policy.validate(proposal, wallet);
      const portfolio = await this.portfolio.read(wallet);
      if (portfolio.gasWei < this.limits.minGasWei) throw new Error("Insufficient ETH gas reserve");
      if (proposal.operation === "deposit" && proposal.amountJpyc > portfolio.liquidJpyc) throw new Error("Insufficient liquid JPYC");
      if ((proposal.operation === "withdraw" || proposal.operation === "redeem") && proposal.amountJpyc > portfolio.maxWithdraw) throw new Error("Withdrawal exceeds maxWithdraw");

      const nonce = await new TransactionNonceManager(this.provider, wallet).reserve(
        proposal.transaction.nonce == null ? undefined : Number(proposal.transaction.nonce),
      );
      const fee = await this.provider.getFeeData();
      if (!fee.maxFeePerGas || !fee.maxPriorityFeePerGas) throw new Error("EIP-1559 fee data unavailable");
      if (fee.maxFeePerGas > this.limits.maxGasPriceWei || fee.maxPriorityFeePerGas > this.limits.maxGasPriceWei) throw new Error("Gas price exceeds configured maximum");
      const base: TransactionRequest = { ...proposal.transaction, from: wallet, chainId: 1n, type: 2, nonce, value: 0n,
        maxFeePerGas: fee.maxFeePerGas, maxPriorityFeePerGas: fee.maxPriorityFeePerGas };
      await this.provider.call(base);
      const gasLimit = await this.provider.estimateGas(base);
      if (gasLimit > this.limits.maxGasLimit) throw new Error("Gas limit exceeds configured maximum");
      const tx = { ...base, gasLimit };
      if (this.mode === "dry-run") {
        await this.audit.append({ ...auditBase(), policyResult: "allowed", simulationResult: "passed", status: "dry-run" });
        return { status: "dry-run", gasLimit };
      }
      const raw = await this.signer.signTransaction(tx);
      await this.audit.append({ ...auditBase(), policyResult: "allowed", simulationResult: "passed", status: "signed" });
      const response = await this.provider.broadcastTransaction(raw);
      const receipt = await response.wait(1);
      if (!receipt || receipt.status !== 1) throw new Error("Broadcast transaction failed");
      await this.audit.append({ ...auditBase(), policyResult: "allowed", simulationResult: "passed", status: "broadcast", txHash: response.hash });
      return { status: "broadcast", txHash: response.hash, gasLimit };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      await this.audit.append({ ...auditBase(), policyResult: "denied", simulationResult: "failed", status: "failed", reason });
      throw error;
    }
  }
}
