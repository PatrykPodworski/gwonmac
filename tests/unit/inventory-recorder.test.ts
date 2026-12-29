/** Automatic saving: only complete readings, only changes, and the last one when the character leaves. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { completeInventoryObservation, createInventoryRecorder } from "../../src/renderer/inventory-recorder.ts";
import type { CompanionInventoryState, InventoryItem } from "../../src/renderer/companion-inventory-snapshot.ts";
import type { InventoryObservation } from "../../src/shared/inventory.ts";

type Ready = Extract<CompanionInventoryState, { status: "ready" }>;
const item = (bag: number, slot: number, itemId = slot + 1): InventoryItem => ({
  itemId, bag, slot, checks: { bag: true, slot: true, itemArray: true }, customized: false, modelFile: 1, modelId: 2, type: 11,
  dye: [0, 0, 0], value: 0, interaction: 0, quantity: 1, equipped: 0, profession: 0, salvage: 0, modifiers: [],
  name: [], completeName: [0x101], singleName: [], info: [],
});
const ready = (items: readonly InventoryItem[], more: Partial<Ready> = {}): Ready => ({
  status: "ready", sequence: 2, mapId: 55, instanceType: 0, characterKey: "0123456789abcdef", sex: "female", preSearing: false, accord: false, gold: { character: 40, storage: 900 },
  overflow: false, itemArraySize: 10, rejected: 0, questLog: null, items,
  bags: [...new Set(items.map(({ bag }) => bag))].map((bag) => (
    { bag, type: 1, index: bag - 1, containerItem: 0, itemsCount: items.filter((each) => each.bag === bag).length, capacity: 20 })),
  ...more,
});
const WAITING: CompanionInventoryState = { status: "waiting", reason: "loading" };

function harness(record: (value: InventoryObservation) => Promise<void> = async () => {}) {
  const timers: { callback: () => void; delay: number }[] = [];
  const calls: InventoryObservation[] = [];
  let recorded = 0;
  const refused: string[] = [];
  const recorder = createInventoryRecorder({
    record: (value) => { calls.push(value); return record(value); },
    onRecorded: () => { recorded += 1; }, onRefused: (reason) => refused.push(reason),
    schedule: (callback, delay) => { const timer = { callback, delay }; timers.push(timer); return timer; },
    cancel: (timer) => { timers.splice(timers.indexOf(timer as (typeof timers)[number]), 1); },
  });
  return {
    recorder, calls, timers, refused, get recorded() { return recorded; },
    async fire() { timers.shift()?.callback(); await new Promise((resolve) => setImmediate(resolve)); },
  };
}

describe("Inventory recorder", () => {
  it("refuses a reading that is not complete", () => {
    const items = [item(1, 0), item(8, 0)];
    assert.equal(completeInventoryObservation(ready(items))?.storage, true);
    assert.equal(completeInventoryObservation(ready([item(1, 0)]))?.storage, false);
    const [bag] = ready([item(1, 0)]).bags;
    for (const more of [{ overflow: true }, { rejected: 1 }, { bags: [] }, { bags: [{ ...bag!, itemsCount: 2 }] }]) {
      assert.equal(completeInventoryObservation(ready([item(1, 0)], more)), null);
    }
  });

  it("saves several moves once, and an unchanged inventory never again", async () => {
    const run = harness();
    run.recorder.update(ready([item(1, 0)]));
    run.recorder.update(ready([item(1, 0), item(1, 1)]));
    assert.equal(run.timers.length, 1);
    await run.fire();
    assert.deepEqual([run.calls.length, run.calls[0]?.items.length, run.recorded], [1, 2, 1]);
    // A new login gives every item another session number; that is not a change.
    run.recorder.update(ready([item(1, 0, 90), item(1, 1, 91)]));
    await run.fire();
    assert.equal(run.calls.length, 1);
  });

  it("saves the last reading at once when the character leaves", async () => {
    const run = harness();
    run.recorder.update(ready([item(1, 0)]));
    run.recorder.update(WAITING);
    assert.deepEqual([run.calls.length, run.timers.length], [1, 0]);
    run.recorder.update(WAITING);
    assert.equal(run.calls.length, 1);
  });

  it("drops what is not saved when saving is turned off", async () => {
    const run = harness();
    run.recorder.update(ready([item(1, 0)]));
    run.recorder.discard();
    run.recorder.update(WAITING);
    assert.deepEqual([run.calls.length, run.timers.length], [0, 0]);
  });

  it("tries a failed save again later", async () => {
    let fail = true;
    const run = harness(async () => { if (fail) throw new Error("disk is full"); });
    run.recorder.update(ready([item(1, 0)]));
    await run.fire();
    assert.deepEqual([run.refused, run.recorded, run.timers.map(({ delay }) => delay)], [["disk is full"], 0, [30_000]]);
    fail = false;
    await run.fire();
    assert.deepEqual([run.calls.length, run.recorded, run.timers.length], [2, 1, 0]);
  });
});
