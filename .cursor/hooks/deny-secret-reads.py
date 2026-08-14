#!/usr/bin/env python3
"""Keep keystores and env secrets out of model context."""
import json
import os
import re
import sys

DENY = [
    r"(^|/)\.env$",
    r"(^|/)\.env\.[^/]+$",
    r"\.keystore\.json$",
    r"(^|/)tac-seed-wallet\.json$",
    r"(^|/)secrets/",
    r"\.(pem|key)$",
    r"(^|/)id_rsa$",
]
ALLOW = [
    r"\.env\.example$",
]


def main() -> None:
    raw = sys.stdin.read()
    try:
        payload = json.loads(raw) if raw.strip() else {}
    except json.JSONDecodeError:
        print(json.dumps({"permission": "allow"}))
        return
    path = str(payload.get("file_path") or "").replace("\\", "/")
    name = os.path.basename(path)
    relative = path
    if any(re.search(p, name) or re.search(p, relative) for p in ALLOW):
        print(json.dumps({"permission": "allow"}))
        return
    for pattern in DENY:
        if re.search(pattern, relative, re.IGNORECASE):
            print(
                json.dumps(
                    {
                        "permission": "deny",
                        "user_message": "Secret or keystore files are not readable by the agent.",
                    }
                )
            )
            return
    print(json.dumps({"permission": "allow"}))


if __name__ == "__main__":
    main()
