import { Contract, getAddress, JsonRpcProvider } from "ethers";
import { ERC20_ABI, STRATEGY_ABI, VAULT_ABI } from "./contracts.js";
import { JPYC_ADDRESS, STRATEGY_ADDRESS, TAC_CHAIN_ID, VAULT_ADDRESS, VAULT_IMPLEMENTATION } from "./constants.js";

export function parseEip1167Implementation(code: string): string | null {
  const match = code.toLowerCase().match(/^0x363d3d373d3d3d363d73([0-9a-f]{40})5af43d82803e903d91602b57fd5bf3$/);
  return match ? getAddress(`0x${match[1]}`) : null;
}

export async function verifyVault(provider: JsonRpcProvider) {
  const actualChainId = BigInt(await provider.send("eth_chainId", []));
  if (actualChainId !== TAC_CHAIN_ID) throw new Error(`Wrong chain: ${actualChainId}`);
  const [jpycCode, vaultCode, strategyCode] = await Promise.all([
    provider.getCode(JPYC_ADDRESS), provider.getCode(VAULT_ADDRESS), provider.getCode(STRATEGY_ADDRESS),
  ]);
  if ([jpycCode, vaultCode, strategyCode].some((code) => code === "0x")) throw new Error("A fixed contract address has no bytecode");
  const implementation = parseEip1167Implementation(vaultCode);
  if (implementation !== VAULT_IMPLEMENTATION) throw new Error(`Unexpected Vault implementation: ${implementation}`);
  const jpyc = new Contract(JPYC_ADDRESS, ERC20_ABI, provider);
  const vault = new Contract(VAULT_ADDRESS, VAULT_ABI, provider);
  const strategy = new Contract(STRATEGY_ADDRESS, STRATEGY_ABI, provider);
  const [decimals, asset, apiVersion, vaultShutdown, queue, strategyAsset, strategyName, strategyVersion, strategyShutdown, roleManager, accountant, management, keeper] = await Promise.all([
    jpyc.decimals(), vault.asset(), vault.apiVersion(), vault.isShutdown(), vault.get_default_queue(),
    strategy.asset(), strategy.name(), strategy.apiVersion(), strategy.isShutdown(),
    vault.role_manager(), vault.accountant(), strategy.management(), strategy.keeper(),
  ]);
  if (Number(decimals) !== 18 || getAddress(asset) !== JPYC_ADDRESS || getAddress(strategyAsset) !== JPYC_ADDRESS) throw new Error("JPYC asset verification failed");
  if (!(queue as string[]).map(getAddress).includes(STRATEGY_ADDRESS)) throw new Error("Expected strategy is absent from the Vault queue");
  if (vaultShutdown || strategyShutdown) throw new Error("Vault or strategy is shutdown");
  return {
    chainId: actualChainId.toString(), JPYC_ADDRESS, VAULT_ADDRESS, implementation,
    apiVersion, vaultShutdown, queue, STRATEGY_ADDRESS, strategyName, strategyVersion,
    strategyShutdown, roleManager, accountant, management, keeper,
  };
}
