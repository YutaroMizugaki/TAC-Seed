import { Interface } from "ethers";
import { parseJpyc } from "../v0/amounts.js";
import { ERC20_ABI, VAULT_ABI } from "../v0/contracts.js";
import { JPYC_ADDRESS, TAC_CHAIN_ID, VAULT_ADDRESS } from "../v0/constants.js";
import type { TransactionProposal } from "./security-policy.js";

const jpycInterface = new Interface(ERC20_ABI);
const vaultInterface = new Interface(VAULT_ABI);

export type DryRunOperation = "approve" | "deposit" | "withdraw";

export function buildDryRunProposal(operation: DryRunOperation, amountText: string, walletAddress: string): TransactionProposal {
  const amountJpyc = parseJpyc(amountText);
  if (amountJpyc <= 0n) throw new Error("Amount must be greater than zero");

  if (operation === "approve") {
    return {
      operation,
      amountJpyc,
      transaction: {
        to: JPYC_ADDRESS,
        data: jpycInterface.encodeFunctionData("approve", [VAULT_ADDRESS, amountJpyc]),
        chainId: TAC_CHAIN_ID,
        value: 0n,
      },
    };
  }

  const functionName = operation === "deposit" ? "deposit" : "withdraw";
  const args = operation === "deposit"
    ? [amountJpyc, walletAddress]
    : [amountJpyc, walletAddress, walletAddress];
  return {
    operation,
    amountJpyc,
    transaction: {
      to: VAULT_ADDRESS,
      data: vaultInterface.encodeFunctionData(functionName, args),
      chainId: TAC_CHAIN_ID,
      value: 0n,
    },
  };
}
