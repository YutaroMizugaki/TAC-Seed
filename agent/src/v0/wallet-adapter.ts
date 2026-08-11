import { Wallet, type Signer } from "ethers";
import { readPrivateFile, writePrivateFile } from "./files.js";

export interface WalletAdapter {
  create(password: string): Promise<string>;
  unlock(password: string): Promise<Signer>;
}

export class EncryptedKeystoreWallet implements WalletAdapter {
  constructor(private readonly keystorePath: string) {}

  async create(password: string): Promise<string> {
    if (password.length < 12) throw new Error("Keystore password must contain at least 12 characters");
    const wallet = Wallet.createRandom();
    const encrypted = await wallet.encrypt(password);
    await writePrivateFile(this.keystorePath, encrypted, true);
    return wallet.address;
  }

  async unlock(password: string): Promise<Signer> {
    const encrypted = await readPrivateFile(this.keystorePath);
    return Wallet.fromEncryptedJson(encrypted, password);
  }
}
