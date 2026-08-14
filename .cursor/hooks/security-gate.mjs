#!/usr/bin/env node

import { readFileSync } from "node:fs";

const secretPath = /(?:^|[\s'"/])(?:\.env(?:\.[^\s'"/]*)?|\.npmrc|\.pypirc|[^\s'"/]*(?:keystore|mnemonic|seed-phrase|private-key)[^\s'"/]*|tac-seed-wallet\.json|application_default_credentials\.json|agent\/(?:secrets|data|state)(?:\/|$)|[^\s'"/]*\.(?:pem|key|p12|pfx))(?:$|[\s'"/])/i;
const readLike = /(?:^|[;&|]\s*|\s)(?:cat|less|more|head|tail|sed|awk|grep|rg|find|jq|base64|xxd|strings|cp|scp|rsync|tar|zip|node|python\d*)\b/i;

const blockedShell = [
  ["on-chain broadcast", /\bforge\s+script\b[\s\S]*--broadcast\b/i],
  ["on-chain send", /\bcast\s+send\b|eth_sendRawTransaction|broadcastTransaction/i],
  ["contract deployment", /\bforge\s+create\b|\bhardhat\b[\s\S]*\bdeploy\b|\bmainnet\b[\s\S]*\bdeploy\b/i],
  ["service deployment", /\bgcloud\s+run\s+deploy\b|\bvercel\b[\s\S]*--prod\b|\bfirebase\s+deploy\b/i],
  ["transaction signing", /\bsignTransaction\b|\bsignMessage\b|\bgcloud\s+kms\b[\s\S]*\basymmetric-sign\b/i],
  ["live execution mode", /\bEXECUTION_MODE\s*=\s*(?:execute|broadcast)\b/i],
  ["secret value in arguments", /(?:^|\s)(?:PRIVATE_KEY|MNEMONIC|SEED_PHRASE)\s*=|--(?:private-key|mnemonic|seed-phrase)\b/i],
  ["secret manager read", /\bgcloud\s+secrets\s+versions\s+access\b/i],
  ["KMS or secret destruction", /\bgcloud\s+(?:kms\b[\s\S]*\b(?:destroy|disable)\b|secrets\s+(?:delete|versions\s+destroy)\b)/i],
  ["forced Git push", /\bgit\s+push\b[\s\S]*(?:--force(?:-with-lease)?\b|(?:^|\s)-f(?:\s|$))/i],
  ["destructive Git reset", /\bgit\s+reset\b[\s\S]*--hard\b/i],
  ["Git history rewrite", /\bgit\s+(?:rebase|filter-branch|filter-repo)\b|\bgit\s+commit\b[\s\S]*--amend\b/i],
  ["Git ref or tag deletion", /\bgit\s+tag\s+-d\b|\bgit\s+push\b[\s\S]*(?:--delete\b|:refs\/tags\/)/i],
  ["destructive file removal", /\brm\s+(?:-[^\s]*r[^\s]*f|-[^\s]*f[^\s]*r)\b|\bgit\s+clean\b[\s\S]*-[^\s]*f/i],
];

function result(permission, reason = "") {
  const message = reason ? `TAC Seed safety gate: ${reason} is blocked.` : "";
  return { permission, ...(message && { user_message: message, agent_message: message }) };
}

function inspect(mode, payload) {
  if (!payload || typeof payload !== "object") return result("deny", "invalid hook input");

  if (mode === "file") {
    const path = String(payload.file_path ?? payload.path ?? payload.uri ?? "");
    return secretPath.test(` ${path} `) ? result("deny", "secret file access") : result("allow");
  }

  if (mode === "mcp") {
    const tool = String(payload.tool_name ?? payload.name ?? "");
    const input = JSON.stringify(payload.tool_input ?? payload.arguments ?? payload.input ?? {});
    if (secretPath.test(` ${input} `)) return result("deny", "secret data access through MCP");
    if (/(?:^|[_.-])(?:create|update|delete|remove|write|send|publish|deploy|merge|push|transfer|sign|broadcast|execute|approve)(?:$|[_.-])/i.test(tool)) {
      return result("deny", "mutating MCP operation");
    }
    return result("allow");
  }

  if (mode !== "shell") return result("deny", "unknown hook mode");
  const command = String(payload.command ?? payload.tool_input?.command ?? "");
  if (!command.trim()) return result("deny", "empty shell command");
  if (secretPath.test(` ${command} `) && readLike.test(command)) return result("deny", "secret file access");
  if (/\bnpm\s+run\s+tac:execute\b/i.test(command) && !/\bEXECUTION_MODE\s*=\s*dry-run\b/i.test(command)) {
    return result("deny", "execution CLI without explicit dry-run mode");
  }
  for (const [reason, pattern] of blockedShell) {
    if (pattern.test(command)) return result("deny", reason);
  }
  return result("allow");
}

function selfTest() {
  const cases = [
    ["allows tests", "shell", { command: "forge test" }, "allow"],
    ["allows explicit dry-run", "shell", { command: "EXECUTION_MODE=dry-run npm run tac:execute" }, "allow"],
    ["blocks broadcast", "shell", { command: "forge script Deploy --broadcast" }, "deny"],
    ["blocks send", "shell", { command: "cast send 0xabc 'transfer(address,uint256)'" }, "deny"],
    ["blocks secret args", "shell", { command: "PRIVATE_KEY=0x123 forge script Deploy" }, "deny"],
    ["blocks env reads", "shell", { command: "cat .env.production" }, "deny"],
    ["blocks force push", "shell", { command: "git push --force-with-lease" }, "deny"],
    ["blocks hard reset", "shell", { command: "git reset --hard HEAD~1" }, "deny"],
    ["blocks history rewrite", "shell", { command: "git rebase -i HEAD~3" }, "deny"],
    ["blocks tag deletion", "shell", { command: "git tag -d production" }, "deny"],
    ["blocks mainnet deploy", "shell", { command: "npx hardhat run scripts/deploy.ts --network mainnet" }, "deny"],
    ["blocks service deploy", "shell", { command: "gcloud run deploy tac-seed-api" }, "deny"],
    ["blocks secret manager reads", "shell", { command: "gcloud secrets versions access latest --secret=x" }, "deny"],
    ["blocks KMS destruction", "shell", { command: "gcloud kms keys versions disable 1" }, "deny"],
    ["blocks keystore reads", "shell", { command: "jq . wallet.keystore.json" }, "deny"],
    ["blocks recursive removal", "shell", { command: "rm -rf contracts/out" }, "deny"],
    ["blocks direct secret reads", "file", { file_path: "/repo/.env" }, "deny"],
    ["blocks invalid payloads", "shell", null, "deny"],
    ["blocks mutating MCP", "mcp", { tool_name: "wallet_transfer", arguments: {} }, "deny"],
    ["allows read MCP", "mcp", { tool_name: "get_balance", arguments: {} }, "allow"],
  ];
  const failed = cases.filter(([, mode, payload, expected]) => inspect(mode, payload).permission !== expected);
  if (failed.length) {
    console.error(JSON.stringify({ passed: false, failed: failed.map(([name]) => name) }));
    process.exit(1);
  }
  console.log(JSON.stringify({ passed: true, cases: cases.length }));
}

if (process.argv.includes("--self-test")) {
  selfTest();
} else {
  const mode = process.argv[2];
  let payload;
  try {
    payload = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    process.stdout.write(JSON.stringify(result("deny", "malformed hook input")));
    process.exit(0);
  }
  process.stdout.write(JSON.stringify(inspect(mode, payload)));
}
