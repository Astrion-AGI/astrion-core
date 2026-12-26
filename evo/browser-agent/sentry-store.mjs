import { chmod, mkdir, open, readFile, rename, unlink } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

/** Atomic, serialized persistence for a host-owned SENTRY snapshot. */
export class SentrySnapshotStore {
  #queue = Promise.resolve();

  constructor(filePath) {
    if (typeof filePath !== "string" || !path.isAbsolute(filePath)) {
      throw new TypeError("SENTRY snapshot path must be absolute.");
    }
    this.filePath = filePath;
  }

  async load(restore) {
    if (typeof restore !== "function") throw new TypeError("A host restore callback is required.");
    let snapshot;
    try {
      snapshot = JSON.parse(await readFile(this.filePath, "utf8"));
    } catch (error) {
      if (error?.code === "ENOENT") return null;
      throw new Error("Stored browser SENTRY state is invalid; refusing unsafe reset: " + String(error?.message || error));
    }
    return restore(snapshot);
  }

  persist(snapshot) {
    const serialized = JSON.stringify(snapshot);
    if (typeof serialized !== "string" || Buffer.byteLength(serialized) > 2_000_000) {
      throw new RangeError("SENTRY snapshot is invalid or exceeds the storage limit.");
    }
    this.#queue = this.#queue.catch(() => {}).then(async () => {
      await mkdir(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
      // mkdir mode is ignored for an existing directory; enforce private state storage.
      await chmod(path.dirname(this.filePath), 0o700);
      const temporary = this.filePath + "." + crypto.randomBytes(8).toString("hex") + ".tmp";
      let fileHandle;
      try {
        fileHandle = await open(temporary, "wx", 0o600);
        await fileHandle.writeFile(serialized, "utf8");
        await fileHandle.sync();
        await fileHandle.close();
        fileHandle = undefined;
        await rename(temporary, this.filePath);
        // Persist the rename itself, not just the snapshot bytes.
        const directoryHandle = await open(path.dirname(this.filePath), "r");
        try { await directoryHandle.sync(); } finally { await directoryHandle.close(); }
      } catch (error) {
        await fileHandle?.close().catch(() => {});
        await unlink(temporary).catch(() => {});
        throw error;
      }
    });
    return this.#queue;
  }
}
