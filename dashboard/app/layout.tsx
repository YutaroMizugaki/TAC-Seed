import Link from "next/link";
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "TAC Seed", description: "Read-only Base USDC treasury dashboard" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ja"><body>
    <header className="topbar">
      <Link className="brand" href="/"><span className="seed">●</span> TAC Seed</Link>
      <nav><Link href="/">Overview</Link><Link href="/deposit">入金</Link><Link href="/transactions">Transactions</Link><Link href="/system">System</Link></nav>
      <span className="readonly">READ ONLY</span>
    </header>
    <main>{children}</main>
    <footer>Base · USDC / ETH · Read-only data may be delayed. No cloud signer.</footer>
  </body></html>;
}
