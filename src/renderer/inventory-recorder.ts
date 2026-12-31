/**
 * Saves the current character's items on this Mac each time they change.
 *
 * It reports only a complete reading: every bag holds the number of items that
 * Guild Wars counts for it. A map load or a half-filled bag therefore never
 * replaces saved items with fewer ones.
 */
import { isStorageBag, type InventoryObservation } from "../shared/inventory.js";
import { travelCharacterKey } from "../shared/travel-history.js";
import type { CompanionInventoryState } from "./companion-inventory-snapshot.js";

/** Moving several items in a row becomes one save. */
const SETTLE_MS = 2_000;
const RETRY_MS = 30_000;
const FAILING_AFTER_MS = 60_000;

type ReadyInventory = Extract<CompanionInventoryState, { status: "ready" }>;

export function completeInventoryObservation(state: ReadyInventory): InventoryObservation | null {
  if (state.overflow || state.rejected !== 0 || state.bags.length === 0) return null;
  const counts = new Map<number, number>();
  for (const { bag } of state.items) counts.set(bag, (counts.get(bag) ?? 0) + 1);
  if (state.bags.some(({ bag, itemsCount }) => (counts.get(bag) ?? 0) !== itemsCount)) return null;
  return {
    characterKey: travelCharacterKey(state.characterKey),
    sex: state.sex,
    preSearing: state.preSearing,
    accord: state.accord,
    gold: state.gold,
    // A character before the Searing or in Melandru's Accord has bags of its own, not the shared storage.
    // While the Accord is unknown the saved storage stays as it is.
    storage: state.preSearing || state.accord !== false ? [] : state.bags.map(({ bag }) => bag).filter(isStorageBag),
    items: state.items.map((item) => ({
      bag: item.bag, slot: item.slot, modelFile: item.modelFile, modelId: item.modelId, type: item.type,
      dye: [item.dye[0]!, item.dye[1]!, item.dye[2]!] as const, value: item.value, interaction: item.interaction,
      quantity: item.quantity, profession: item.profession, customized: item.customized,
      name: item.completeName, info: item.info,
    })),
  };
}

/** A reading without a known Accord says nothing about the storage, so the storage of the one before it stays. */
function withStorageOf(reading: InventoryObservation, before: InventoryObservation): InventoryObservation {
  if (before.storage.length === 0) return reading;
  return {
    ...reading, accord: before.accord, storage: before.storage,
    items: [...reading.items.filter(({ bag }) => !isStorageBag(bag)), ...before.items.filter(({ bag }) => isStorageBag(bag))],
  };
}

export function createInventoryRecorder(input: Readonly<{
  record(value: InventoryObservation): Promise<void>;
  onRecorded(): void;
  onRefused(reason: string): void;
  /** Whether the item region is switched on. Only then is a missing reading a problem. */
  active: () => boolean;
  schedule?: (callback: () => void, delay: number) => unknown;
  cancel?: (timer: unknown) => void;
  now?: () => number;
}>) {
  const schedule = input.schedule ?? ((callback, delay) => globalThis.setTimeout(callback, delay));
  const cancel = input.cancel ?? ((timer) => globalThis.clearTimeout(timer as number));
  const now = input.now ?? Date.now;
  /** The newest complete reading of each character that is not saved yet, the last updated one at the end. */
  const waiting = new Map<string, InventoryObservation>();
  /** What the file holds of each character, as far as it is known. */
  const saved = new Map<string, string>();
  /** Whose reading had each storage bag last. A waiting reading of anyone else holds an older bag. */
  const storageReaders = new Map<number, string>();
  let storageGold: number | null = null;
  /** Whose save is under way. Null once its reading is dropped: the save counts for nothing and is not tried again. */
  let underWay: string | null = null;
  /** Since when the current character, or the whole publication, cannot be read. */
  let unreadableSince: number | null = null;
  /** Since when the storage cannot be saved, because the Accord of the current character is unknown. */
  let modeUnknownSince: number | null = null;
  /** Since when the changes of each character wait for a save that works. */
  const unsavedSince = new Map<string, number>();
  let timer: unknown = null;
  let saving = false;
  let disposed = false;

  const wait = (delay: number) => {
    if (timer === null && !saving) timer = schedule(save, delay);
  };
  function save(): void {
    timer = null;
    const [key, reading] = [...waiting].at(-1) ?? [];
    if (key === undefined || reading === undefined) return;
    waiting.delete(key);
    const observation: InventoryObservation = {
      ...reading,
      storage: reading.storage.filter((bag) => storageReaders.get(bag) === key),
      // The amount belongs to the newest reading of the storage, whoever made it.
      gold: reading.gold && { ...reading.gold, storage: storageGold ?? reading.gold.storage },
    };
    const content = JSON.stringify(observation);
    if (content === saved.get(key)) {
      unsavedSince.delete(key);
      if (waiting.size > 0) wait(SETTLE_MS);
      return;
    }
    underWay = key;
    saving = true;
    // The storage is shared: after this save an equal reading of anyone else is no longer what the file holds.
    if (observation.storage.length > 0) saved.clear();
    else saved.delete(key);
    if (!unsavedSince.has(key)) unsavedSince.set(key, now());
    let next = SETTLE_MS;
    input.record(observation).then(
      () => {
        if (underWay === key) {
          saved.set(key, content);
          unsavedSince.delete(key);
        }
        if (!disposed) input.onRecorded();
      },
      (error: unknown) => {
        input.onRefused(error instanceof Error ? error.message : "unknown");
        if (underWay !== key) return;
        next = RETRY_MS;
        if (waiting.has(key)) return;
        // Behind the readings that arrived since.
        const newer = [...waiting];
        waiting.clear();
        for (const [each, value] of [[key, reading] as const, ...newer]) waiting.set(each, value);
      },
    ).finally(() => {
      saving = false;
      if (waiting.size > 0) wait(next);
    });
  }

  function discard(): void {
    underWay = null;
    waiting.clear();
    unsavedSince.clear();
    unreadableSince = null;
    modeUnknownSince = null;
    if (timer !== null) cancel(timer);
    timer = null;
  }

  const lasting = (since: number | null) => since !== null && now() - since >= FAILING_AFTER_MS;
  return Object.freeze({
    update(state: CompanionInventoryState): void {
      const observation = state.status === "ready" ? completeInventoryObservation(state) : null;
      if (observation !== null) {
        unreadableSince = null;
        const key = observation.characterKey;
        for (const bag of observation.storage) storageReaders.set(bag, key);
        if (observation.storage.length > 0 && observation.gold !== null) storageGold = observation.gold.storage;
        if (observation.accord !== null || observation.preSearing) modeUnknownSince = null;
        else modeUnknownSince ??= now();
        const before = waiting.get(key);
        waiting.delete(key);
        waiting.set(key, observation.accord === null && before ? withStorageOf(observation, before) : observation);
        wait(SETTLE_MS);
        return;
      }
      // An incomplete reading never replaces a complete one that waits.
      if (state.status === "ready" || state.reason === "snapshot") {
        unreadableSince ??= now();
        return;
      }
      if (state.reason === "loading" || !input.active()) unreadableSince = null;
      else unreadableSince ??= now();
      modeUnknownSince = null;
      if (timer !== null) {
        // The character leaves: save the last complete reading now.
        cancel(timer);
        save();
      }
    },
    /** Whether new items stay unsaved for longer than a map load or a short disk problem takes. */
    failing: (): boolean => lasting(unreadableSince) || lasting(modeUnknownSince) || [...unsavedSince.values()].some(lasting),
    /** The item region is switched off, so no reading is expected. */
    paused(): void {
      unreadableSince = null;
      modeUnknownSince = null;
    },
    /** The player deleted the saved items of one character, or all: older readings are dropped, and each one counts as new. */
    forget(characterKey?: string): void {
      if (characterKey === undefined) {
        discard();
        saved.clear();
        return;
      }
      waiting.delete(characterKey);
      saved.delete(characterKey);
      unsavedSince.delete(characterKey);
      if (underWay === characterKey) underWay = null;
    },
    /** The player turned saving off: what is not saved yet is dropped. */
    discard,
    dispose(): void {
      disposed = true;
      discard();
    },
  });
}
