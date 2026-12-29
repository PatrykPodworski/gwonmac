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
    storage: state.bags.some(({ bag }) => isStorageBag(bag)),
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
}>) {
  const schedule = input.schedule ?? ((callback, delay) => globalThis.setTimeout(callback, delay));
  const cancel = input.cancel ?? ((timer) => globalThis.clearTimeout(timer as number));
  let latest: ReadyInventory | null = null;
  let saved: string | null = null;
  let timer: unknown = null;
  let saving = false;
  let disposed = false;

  const wait = (delay: number) => {
    if (timer === null && !saving && !disposed) timer = schedule(save, delay);
  };
  function save(): void {
    timer = null;
    const state = latest;
    latest = null;
    const observation = state && completeInventoryObservation(state);
    if (observation === null) return;
    const content = JSON.stringify(observation);
    if (content === saved) return;
    saving = true;
    let next = SETTLE_MS;
    input.record(observation).then(
      () => { saved = content; if (!disposed) input.onRecorded(); },
      (error: unknown) => {
        next = RETRY_MS;
        latest ??= state;
        input.onRefused(error instanceof Error ? error.message : "unknown");
      },
    ).finally(() => {
      saving = false;
      if (latest !== null) wait(next);
    });
  }

  function discard(): void {
    latest = null;
    if (timer !== null) cancel(timer);
    timer = null;
  }

  return Object.freeze({
    update(state: CompanionInventoryState): void {
      if (state.status === "ready") {
        latest = state;
        wait(SETTLE_MS);
      } else if (timer !== null) {
        // The character leaves: save the last complete reading now.
        cancel(timer);
        save();
      }
    },
    /** The player turned saving off: what is not saved yet is dropped. */
    discard,
    dispose(): void {
      disposed = true;
      discard();
    },
  });
}
