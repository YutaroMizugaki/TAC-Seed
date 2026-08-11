import { chmod, mkdir, open, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

export async function ensurePrivateParent(filePath: string): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  await chmod(path.dirname(filePath), 0o700);
}

export async function writePrivateFile(filePath: string, content: string, exclusive = false): Promise<void> {
  await ensurePrivateParent(filePath);
  if (exclusive) {
    const handle = await open(filePath, "wx", 0o600);
    try { await handle.writeFile(content, "utf8"); } finally { await handle.close(); }
  } else {
    await writeFile(filePath, content, { encoding: "utf8", mode: 0o600 });
  }
  await chmod(filePath, 0o600);
}

export async function readPrivateFile(filePath: string): Promise<string> {
  const info = await stat(filePath);
  if ((info.mode & 0o077) !== 0) throw new Error(`${filePath} permissions are too broad; run chmod 600`);
  return readFile(filePath, "utf8");
}
