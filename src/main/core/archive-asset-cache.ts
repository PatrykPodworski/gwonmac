/**
 * The on-disk cache of what was decoded out of one Guild Wars archive.
 *
 * The directory is keyed by the chunk hashes rather than by a path: those
 * identify the archive's contents exactly, so a re-download to a different
 * location reuses the cache and an ArenaNet patch cannot.
 *
 * It carries its own recovery because it is nested: the boot-time sweep in
 * `documentDirectories` walks a fixed list of directories and does not
 * descend, so nothing else would ever collect an abandoned temporary file.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { sweepOrphans, writeAtomic } from "./atomic-file.js";
import type { ChunkStore } from "./chunk-store.js";

export class ArchiveAssetCache {
  readonly #root: string;
  readonly #swept = new Set<string>();

  constructor(cacheRoot: string, store: Pick<ChunkStore, "hashes">) {
    this.#root = path.join(
      cacheRoot,
      createHash("sha256").update(store.hashes.join("")).digest("hex").slice(0, 32),
    );
  }

  /** Rejects when the asset was not decoded yet. */
  read(name: string): Promise<Buffer> {
    return readFile(path.join(this.#root, name));
  }

  /** A cache that cannot be written costs speed, never correctness. */
  async write(name: string, bytes: Buffer): Promise<void> {
    const file = path.join(this.#root, name);
    const directory = path.dirname(file);
    try {
      await mkdir(directory, { recursive: true });
      if (!this.#swept.has(directory)) {
        this.#swept.add(directory);
        await sweepOrphans(directory);
      }
      await writeAtomic(file, bytes);
    } catch {
      // The asset is served all the same.
    }
  }
}
