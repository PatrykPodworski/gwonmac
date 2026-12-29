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

export function createInventoryRecorder(input: Readonly<{
  record(value: InventoryObservation): Promise<void>;
  onRecorded(): void;
  onRefused(reason: string): void;
  schedule?: (callback: () => void, delay: number) => unknown;
  cancel?: (timer: unknown) => void;
  now?: () => number;
}>) {
  const schedule = input.schedule ?? ((callback, delay) => globalThis.setTimeout(callback, delay));
  const cancel = input.cancel ?? ((timer) => globalThis.clearTimeout(timer as number));
  const now = input.now ?? Date.now;
  /** The newest complete reading of each character that is not saved yet, the last updated one at the end. */
  const waiting = new Map<string, InventoryObservation>();
  const saved = new Map<string, string>();
  /** Whose reading had the shared storage last. A waiting reading of anyone else holds an older storage. */
  let storageReader: string | null = null;
  /** Raised when readings are dropped: a save from before counts for nothing and is not tried again. */
  let generation = 0;
  /** Since when the current character, or the whole publication, cannot be read. */
  let unreadableSince: number | null = null;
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
    const observation = key === storageReader ? reading : { ...reading, storage: [] };
    const content = JSON.stringify(observation);
    if (content === saved.get(key)) {
      unsavedSince.delete(key);
      if (waiting.size > 0) wait(SETTLE_MS);
      return;
    }
    const started = generation;
    saving = true;
    if (!unsavedSince.has(key)) unsavedSince.set(key, now());
    let next = SETTLE_MS;
    input.record(observation).then(
      () => {
        if (started === generation) {
          saved.set(key, content);
          unsavedSince.delete(key);
        }
        if (!disposed) input.onRecorded();
      },
      (error: unknown) => {
        input.onRefused(error instanceof Error ? error.message : "unknown");
        if (started !== generation) return;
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
    generation += 1;
    waiting.clear();
    unsavedSince.clear();
    unreadableSince = null;
    if (timer !== null) cancel(timer);
    timer = null;
  }

  const lasting = (since: number | null) => since !== null && now() - since >= FAILING_AFTER_MS;
  return Object.freeze({
    update(state: CompanionInventoryState): void {
      const observation = state.status === "ready" ? completeInventoryObservation(state) : null;
      if (observation !== null) {
        unreadableSince = null;
        if (observation.storage.length > 0) storageReader = observation.characterKey;
        waiting.delete(observation.characterKey);
        waiting.set(observation.characterKey, observation);
        wait(SETTLE_MS);
        return;
      }
      // An incomplete reading never replaces a complete one that waits.
      if (state.status === "ready" || state.reason === "snapshot") {
        unreadableSince ??= now();
        return;
      }
      unreadableSince = null;
      if (timer !== null) {
        // The character leaves: save the last complete reading now.
        cancel(timer);
        save();
      }
    },
    /** Whether new items stay unsaved for longer than a map load or a short disk problem takes. */
    failing: (): boolean => lasting(unreadableSince) || [...unsavedSince.values()].some(lasting),
    /** The player deleted the saved items: older readings are dropped, and every character counts as new. */
    forget(): void {
      discard();
      saved.clear();
    },
    /** The player turned saving off: what is not saved yet is dropped. */
    discard,
    dispose(): void {
      disposed = true;
      discard();
    },
  });
}
