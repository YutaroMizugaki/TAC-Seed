"use client";

import { useState } from "react";

export function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1_500);
  }

  return <button className="copy-button" type="button" onClick={copy}>
    {copied ? "コピーしました" : "アドレスをコピー"}
  </button>;
}
