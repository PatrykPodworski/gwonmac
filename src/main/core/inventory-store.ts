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
import { quarantineCorruptDocument } from "./corrupt-document.js";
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
  #lock(path: string): Mutex {
    let lock = this.#locks.get(path);
    if (!lock) { lock = new Mutex(); this.#locks.set(path, lock); }
    return lock;
  }
  get(path: string): Promise<InventoryDocument> {
    return this.#lock(path).run(() => read(path));
  }
  /** Replaces one character's items, and the shared storage when the game had it loaded. */
  record(
    path: string,
    observation: Pick<InventoryObservation, "characterKey" | "storage" | "preSearing" | "accord" | "gold">,
    items: readonly SavedItem[],
    seenAt = new Date().toISOString(),
  ): Promise<void> {
    return this.#lock(path).run(async () => {
      const document = await read(path);
      const { characterKey, storage, preSearing, gold } = observation;
      if (!Object.hasOwn(document.characters, characterKey)
        && Object.keys(document.characters).length >= INVENTORY_CHARACTER_LIMIT) {
        throw new Error("This account has reached its saved character limit");
      }
      // A mode that could not be read keeps what was known.
      const accord = observation.accord ?? document.characters[characterKey]?.accord ?? false;
      const next: InventoryDocument = {
        ...document,
        storage: storage ? { seenAt, gold: gold?.storage ?? null, items: items.filter((item) => isStorageBag(item.bag)) } : document.storage,
        characters: { ...document.characters, [characterKey]: { seenAt, preSearing, accord, gold: gold?.character ?? null, items: items.filter((item) => !isStorageBag(item.bag)) } },
      };
      await writeAtomicJson(path, next);
    });
  }
  clear(path: string): Promise<void> {
    return this.#lock(path).run(() => rm(path, { force: true }));
  }
}
