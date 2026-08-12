import { Contract, getAddress, JsonRpcProvider, keccak256 } from "ethers";
import { ERC20_ABI, STRATEGY_ABI, VAULT_ABI } from "./contracts.js";
import { CONTRACT_CODE_HASHES, JPYC_ADDRESS, JPYC_NAME, JPYC_SYMBOL, STRATEGY_ADDRESS, TAC_CHAIN_ID, VAULT_ADDRESS, VAULT_IMPLEMENTATION } from "./constants.js";

export function parseEip1167Implementation(code: string): string | null {
  const match = code.toLowerCase().match(/^0x363d3d373d3d3d363d73([0-9a-f]{40})5af43d82803e903d91602b57fd5bf3$/);
  return match ? getAddress(`0x${match[1]}`) : null;
}

export async function verifyVault(provider: JsonRpcProvider) {
  const actualChainId = BigInt(await provider.send("eth_chainId", []));
  if (actualChainId !== TAC_CHAIN_ID) throw new Error(`Wrong chain: ${actualChainId}`);
  const [jpycCode, vaultCode, strategyCode, implementationCode] = await Promise.all([
    provider.getCode(JPYC_ADDRESS), provider.getCode(VAULT_ADDRESS), provider.getCode(STRATEGY_ADDRESS), provider.getCode(VAULT_IMPLEMENTATION),
  ]);
  if ([jpycCode, vaultCode, strategyCode, implementationCode].some((code) => code === "0x")) throw new Error("A fixed contract address has no bytecode");
  const hashes = { jpyc: keccak256(jpycCode), vault: keccak256(vaultCode), strategy: keccak256(strategyCode), implementation: keccak256(implementationCode) };
  for (const key of Object.keys(CONTRACT_CODE_HASHES) as Array<keyof typeof CONTRACT_CODE_HASHES>) {
    if (hashes[key] !== CONTRACT_CODE_HASHES[key]) throw new Error(`Contract bytecode hash mismatch: ${key}`);
  }
  const implementation = parseEip1167Implementation(vaultCode);
  if (implementation !== VAULT_IMPLEMENTATION) throw new Error(`Unexpected Vault implementation: ${implementation}`);
  const jpyc = new Contract(JPYC_ADDRESS, ERC20_ABI, provider);
  const vault = new Contract(VAULT_ADDRESS, VAULT_ABI, provider);
  const strategy = new Contract(STRATEGY_ADDRESS, STRATEGY_ABI, provider);
  const [symbol, tokenName, decimals, asset, apiVersion, vaultShutdown, queue, strategyAsset, strategyName, strategyVersion, strategyShutdown, roleManager, accountant, management, keeper] = await Promise.all([
    jpyc.symbol(), jpyc.name(), jpyc.decimals(), vault.asset(), vault.apiVersion(), vault.isShutdown(), vault.get_default_queue(),
    strategy.asset(), strategy.name(), strategy.apiVersion(), strategy.isShutdown(),
    vault.role_manager(), vault.accountant(), strategy.management(), strategy.keeper(),
  ]);
  if (symbol !== JPYC_SYMBOL || tokenName !== JPYC_NAME || Number(decimals) !== 18 || getAddress(asset) !== JPYC_ADDRESS || getAddress(strategyAsset) !== JPYC_ADDRESS) throw new Error("JPYC asset verification failed");
  if (!(queue as string[]).map(getAddress).includes(STRATEGY_ADDRESS)) throw new Error("Expected strategy is absent from the Vault queue");
  if (vaultShutdown || strategyShutdown) throw new Error("Vault or strategy is shutdown");
  return {
    chainId: actualChainId.toString(), JPYC_ADDRESS, symbol, tokenName, hashes, VAULT_ADDRESS, implementation,
    apiVersion, vaultShutdown, queue, STRATEGY_ADDRESS, strategyName, strategyVersion,
    strategyShutdown, roleManager, accountant, management, keeper,
  };
}
