/**
 * Saves the last seen items of each character, and the storage they share, in
 * the private folder of one account. A character is known only by its key.
 */
import { readFile, rm } from "node:fs/promises";
import {
  EMPTY_INVENTORY, INVENTORY_CHARACTER_LIMIT, isStorageBag, parseInventoryDocument,
  type InventoryDocument, type InventoryObservation, type SavedItem,
} from "../../shared/inventory.js";
import { writeAtomicJson } from "./atomic-file.js";
import { deleteCorruptBackups, quarantineCorruptDocument } from "./corrupt-document.js";
import { Mutex } from "./mutex.js";

async function read(path: string): Promise<InventoryDocument> {
  let text: string;
  try { text = await readFile(path, "utf8"); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return EMPTY_INVENTORY;
    throw error;
  }
  try { return parseInventoryDocument(JSON.parse(text)); } catch {
    await quarantineCorruptDocument(path);
    return EMPTY_INVENTORY;
  }
}

export class InventoryStore {
  readonly #locks = new Map<string, Mutex>();
  readonly #clears = new Map<string, number>();
  #dropped = 0;
  #lock(path: string): Mutex {
    let lock = this.#locks.get(path);
    if (!lock) { lock = new Mutex(); this.#locks.set(path, lock); }
    return lock;
  }
  get(path: string): Promise<InventoryDocument> {
    return this.#lock(path).run(() => read(path));
  }
  /**
   * Changes with each delete, and when the player turns saving off. A save
   * passes the version from before its slow work, so both win over it.
   */
  version(path: string): number {
    return this.#dropped + (this.#clears.get(path) ?? 0);
  }
  /** Saves that started before this moment are not written. */
  dropPending(): void {
    this.#dropped += 1;
  }
  /**
   * Replaces one character's items, and the storage tabs that the game had
   * loaded. An amount or mode that could not be read keeps what was known.
   */
  record(
    path: string,
    observation: Pick<InventoryObservation, "characterKey" | "storage" | "preSearing" | "accord" | "gold">,
    items: readonly SavedItem[],
    version = this.version(path),
    seenAt = new Date().toISOString(),
  ): Promise<void> {
    return this.#lock(path).run(async () => {
      if (version !== this.version(path)) return;
      const document = await read(path);
      const { characterKey, preSearing, gold } = observation;
      const known = Object.hasOwn(document.characters, characterKey) ? document.characters[characterKey] : undefined;
      if (!known && Object.keys(document.characters).length >= INVENTORY_CHARACTER_LIMIT) {
        throw new Error("This account has reached its saved character limit");
      }
      const accord = observation.accord ?? known?.accord ?? false;
      // Only characters of the world share the storage, so an unknown Accord writes none of it.
      const loaded = new Set(!preSearing && observation.accord === false ? observation.storage : []);
      const kept = (document.storage?.items ?? []).filter((item) => !loaded.has(item.bag));
      const next = {
        ...document,
        storage: loaded.size === 0 ? document.storage : {
          // One time covers all tabs, so it never claims more than the oldest one.
          seenAt: kept.length > 0 && document.storage ? document.storage.seenAt : seenAt,
          gold: gold?.storage ?? document.storage?.gold ?? null,
          items: [...kept, ...items.filter((item) => loaded.has(item.bag))],
        },
        characters: { ...document.characters, [characterKey]: {
          seenAt, preSearing, accord, gold: gold?.character ?? known?.gold ?? null, items: items.filter((item) => !isStorageBag(item.bag)),
        } },
      };
      // The reader sets aside a file it does not accept, so such a file must never be written.
      await writeAtomicJson(path, parseInventoryDocument(next));
    });
  }
  clear(path: string): Promise<void> {
    this.#clears.set(path, (this.#clears.get(path) ?? 0) + 1);
    return this.#lock(path).run(async () => {
      await rm(path, { force: true });
      await deleteCorruptBackups(path);
    });
  }
}
