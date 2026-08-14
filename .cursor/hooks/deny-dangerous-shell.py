#!/usr/bin/env python3
"""Block fund-moving and secret-using shell commands. Pattern list is the policy."""
import json
import re
import sys

DENY = [
    (r"--broadcast\b", "Forge broadcast is forbidden in agent sessions."),
    (r"--private-key\b", "Private keys must not be passed on the command line."),
    (r"\bPRIVATE_KEY=", "PRIVATE_KEY is unsupported and must not be injected."),
    (r"\bcast\s+send\b", "cast send moves funds. Use tests or cast call."),
    (r"\bforge\s+create\b", "Contract create/deploy is forbidden in agent sessions."),
    (r"\bgit\s+push\s+(-f|--force)\b", "Force-push is forbidden."),
    (r"\bnpm\s+publish\b", "Package publish is forbidden in agent sessions."),
]


def main() -> None:
    raw = sys.stdin.read()
    try:
        payload = json.loads(raw) if raw.strip() else {}
    except json.JSONDecodeError:
        payload = {}
    command = str(payload.get("command") or "")
    for pattern, reason in DENY:
        if re.search(pattern, command, re.IGNORECASE):
            print(
                json.dumps(
                    {
                        "permission": "deny",
                        "user_message": reason,
                        "agent_message": reason + " Use local tests only. Do not sign or broadcast.",
                    }
                )
            )
            return
    print(json.dumps({"permission": "allow"}))


if __name__ == "__main__":
    main()
