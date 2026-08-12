export const ERC20_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address,address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function name() view returns (string)",
] as const;

export const VAULT_ABI = [
  "function asset() view returns (address)",
  "function apiVersion() view returns (string)",
  "function isShutdown() view returns (bool)",
  "function balanceOf(address) view returns (uint256)",
  "function convertToAssets(uint256) view returns (uint256)",
  "function previewDeposit(uint256) view returns (uint256)",
  "function previewWithdraw(uint256) view returns (uint256)",
  "function previewRedeem(uint256) view returns (uint256)",
  "function maxWithdraw(address) view returns (uint256)",
  "function maxRedeem(address) view returns (uint256)",
  "function deposit(uint256,address) returns (uint256)",
  "function withdraw(uint256,address,address) returns (uint256)",
  "function redeem(uint256,address,address) returns (uint256)",
  "function role_manager() view returns (address)",
  "function accountant() view returns (address)",
  "function get_default_queue() view returns (address[])",
] as const;

export const STRATEGY_ABI = [
  "function asset() view returns (address)",
  "function name() view returns (string)",
  "function apiVersion() view returns (string)",
  "function management() view returns (address)",
  "function keeper() view returns (address)",
  "function isShutdown() view returns (bool)",
] as const;
