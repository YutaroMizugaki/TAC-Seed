"use client";

import { useState } from "react";

export function CopyButton({ value, label = "アドレスをコピー" }: { value: string; label?: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  async function copy() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(value);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
    window.setTimeout(() => setStatus("idle"), 1_500);
  }

  return <button className="copy-button" type="button" onClick={copy}>
    {status === "copied" ? "コピーしました" : status === "failed" ? "コピーに失敗しました" : label}
  </button>;
}
