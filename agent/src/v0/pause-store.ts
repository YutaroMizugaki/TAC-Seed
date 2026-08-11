import { readFile } from "node:fs/promises";
import { writePrivateFile } from "./files.js";

export type PauseState = { paused: boolean; updatedAt: string; reason?: string };

export interface PauseStore {
  read(): Promise<PauseState>;
  set(paused: boolean, reason?: string): Promise<PauseState>;
}

export class FilePauseStore implements PauseStore {
  constructor(private readonly statePath: string) {}

  async read(): Promise<PauseState> {
    try {
      return JSON.parse(await readFile(this.statePath, "utf8")) as PauseState;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return { paused: true, updatedAt: new Date(0).toISOString(), reason: "safe default" };
      }
      throw error;
    }
  }

  async set(paused: boolean, reason?: string): Promise<PauseState> {
    const state = { paused, updatedAt: new Date().toISOString(), ...(reason ? { reason } : {}) };
    await writePrivateFile(this.statePath, `${JSON.stringify(state, null, 2)}\n`);
    return state;
  }
}
