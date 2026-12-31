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
  overflow: false, itemArraySize: 10, rejected: 0, items,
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
  let clock = 0;
  let active = true;
  const recorder = createInventoryRecorder({
    record: (value) => { calls.push(value); return record(value); },
    onRecorded: () => { recorded += 1; }, onRefused: (reason) => refused.push(reason),
    now: () => clock, active: () => active,
    schedule: (callback, delay) => { const timer = { callback, delay }; timers.push(timer); return timer; },
    cancel: (timer) => { timers.splice(timers.indexOf(timer as (typeof timers)[number]), 1); },
  });
  return {
    recorder, calls, timers, refused, get recorded() { return recorded; },
    pass(time: number) { clock += time; }, off() { active = false; },
    async fire() { timers.shift()?.callback(); await new Promise((resolve) => setImmediate(resolve)); },
  };
}

describe("Inventory recorder", () => {
  it("refuses a reading that is not complete", () => {
    const items = [item(1, 0), item(8, 0)];
    assert.deepEqual(completeInventoryObservation(ready(items))?.storage, [8]);
    assert.deepEqual(completeInventoryObservation(ready([item(1, 0)]))?.storage, []);
    // These characters have bags with the same numbers, but not the shared storage.
    assert.deepEqual([{ preSearing: true }, { accord: true }, { accord: null }].map((more) => completeInventoryObservation(ready(items, more))?.storage), [[], [], []]);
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

  it("does not try again when saving was turned off during the save", async () => {
    let fail = () => {};
    const run = harness(() => new Promise((_resolve, reject) => { fail = () => reject(new Error("Inventory is disabled")); }));
    run.recorder.update(ready([item(1, 0)]));
    await run.fire();
    run.recorder.discard();
    fail();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual([run.calls.length, run.timers.length], [1, 0]);
  });

  it("keeps a failed save when another character comes", async () => {
    let fail = true;
    const run = harness(async () => { if (fail) throw new Error("disk is full"); });
    run.recorder.update(ready([item(1, 0)]));
    await run.fire();
    fail = false;
    run.recorder.update(ready([item(1, 1)], { characterKey: "fedcba9876543210" }));
    await run.fire();
    await run.fire();
    assert.deepEqual(run.calls.map(({ characterKey }) => characterKey), ["0123456789abcdef", "fedcba9876543210", "0123456789abcdef"]);
    assert.deepEqual([run.recorded, run.timers.length], [2, 0]);
  });

  it("never writes an older storage over a newer one", async () => {
    let fail = true;
    const run = harness(async () => { if (fail) throw new Error("offline"); });
    run.recorder.update(ready([item(1, 0), item(8, 0)]));
    await run.fire();
    fail = false;
    run.recorder.update(ready([item(1, 1), item(8, 1)], { characterKey: "fedcba9876543210" }));
    await run.fire();
    await run.fire();
    assert.deepEqual(run.calls.map(({ characterKey, storage }) => [characterKey[0], storage]), [["0", [8]], ["f", [8]], ["0", []]]);
  });

  it("saves an unchanged reading when the shared storage changed since", async () => {
    const other = { characterKey: "fedcba9876543210" };
    let fail = false;
    const run = harness(async () => { if (fail) throw new Error("disk is full"); });
    const save = async (state: Ready) => { run.recorder.update(state); await run.fire(); };
    const first = ready([item(1, 0), item(8, 0)]);
    await save(first);
    await save(ready([item(1, 1)], { ...other, bags: [...ready([item(1, 1)]).bags, { ...first.bags[1]!, itemsCount: 0 }] }));
    fail = true;
    await save(ready([item(1, 1), item(8, 0)], other));
    fail = false;
    await save(first);
    assert.deepEqual([run.calls.at(-1)?.characterKey[0], run.calls.at(-1)?.storage, run.calls.at(-1)?.items.length], ["0", [8], 2]);
  });

  it("drops only the storage bags that another character read since", async () => {
    let fail = true;
    const run = harness(async () => { if (fail) throw new Error("offline"); });
    run.recorder.update(ready([item(1, 0), item(6, 0), item(8, 0)]));
    await run.fire();
    fail = false;
    run.recorder.update(ready([item(1, 1), item(6, 1)], { characterKey: "fedcba9876543210", gold: { character: 1, storage: 700 } }));
    await run.fire();
    await run.fire();
    assert.deepEqual([run.calls.at(-1)?.storage, run.calls.at(-1)?.gold], [[8], { character: 40, storage: 700 }]);
  });

  it("keeps the waiting storage when the Accord cannot be read for a moment", async () => {
    const run = harness();
    run.recorder.update(ready([item(1, 0), item(8, 0)]));
    run.recorder.update(ready([item(1, 0), item(1, 1), item(8, 0), item(8, 1)], { accord: null }));
    run.recorder.update(WAITING);
    assert.deepEqual([run.calls[0]?.accord, run.calls[0]?.storage, run.calls[0]?.items.map(({ bag }) => bag)], [false, [8], [1, 1, 8]]);
  });

  it("reports items or an Accord that stay unreadable, but not a region that is switched off", async () => {
    for (const reason of ["unavailable", "stale"] as const) {
      const run = harness();
      run.recorder.update({ status: "waiting", reason });
      run.pass(60_000);
      assert.equal(run.recorder.failing(), true);
      run.recorder.paused();
      assert.equal(run.recorder.failing(), false);
      run.off();
      run.recorder.update({ status: "waiting", reason });
      run.pass(60_000);
      assert.equal(run.recorder.failing(), false);
    }
    const run = harness();
    run.recorder.update(ready([item(1, 0)], { accord: null }));
    await run.fire();
    run.pass(60_000);
    assert.equal(run.recorder.failing(), true);
    run.recorder.update(ready([item(1, 0)]));
    await run.fire();
    assert.equal(run.recorder.failing(), false);
  });

  it("drops waiting readings with a delete, and then saves each character again", async () => {
    let fail = true;
    const run = harness(async () => { if (fail) throw new Error("offline"); });
    run.recorder.update(ready([item(1, 0)]));
    await run.fire();
    run.recorder.forget();
    assert.equal(run.timers.length, 0);
    fail = false;
    for (let login = 0; login < 2; login += 1) {
      run.recorder.update(ready([item(1, 0)]));
      await run.fire();
    }
    assert.equal(run.calls.length, 2);
    run.recorder.forget();
    run.recorder.update(ready([item(1, 0)]));
    await run.fire();
    assert.equal(run.calls.length, 3);
  });

  it("drops the waiting reading of a removed character only, and then saves it again", async () => {
    const other = { characterKey: "fedcba9876543210" };
    let fail = true;
    const run = harness(async () => { if (fail) throw new Error("offline"); });
    run.recorder.update(ready([item(1, 0)]));
    await run.fire();
    run.recorder.update(ready([item(1, 1)], other));
    run.recorder.forget("0123456789abcdef");
    fail = false;
    await run.fire();
    await run.fire();
    assert.deepEqual(run.calls.map(({ characterKey }) => characterKey[0]), ["0", "f"]);
    const save = async (more: Partial<Ready> = {}) => { run.recorder.update(ready([item(1, more === other ? 1 : 0)], more)); await run.fire(); };
    await save();
    run.recorder.forget("0123456789abcdef");
    await save();
    await save(other);
    assert.deepEqual(run.calls.map(({ characterKey }) => characterKey[0]), ["0", "f", "0", "0"]);
  });

  it("does not count a save that was under way when its character was removed", async () => {
    for (const outcome of ["written", "failed"] as const) {
      let finish = () => {};
      const run = harness(() => new Promise((resolve, reject) => { finish = () => { if (outcome === "written") resolve(); else reject(new Error("offline")); }; }));
      run.recorder.update(ready([item(1, 0)]));
      await run.fire();
      run.recorder.forget("0123456789abcdef");
      finish();
      await new Promise((resolve) => setImmediate(resolve));
      // Nothing is tried again by itself.
      assert.deepEqual([run.calls.length, run.timers.length], [1, 0]);
      run.recorder.update(ready([item(1, 0)]));
      await run.fire();
      assert.equal(run.calls.length, 2);
    }
  });

  it("keeps a complete reading when the character leaves with an incomplete one", () => {
    const run = harness();
    run.recorder.update(ready([item(1, 0)]));
    run.recorder.update(ready([], { overflow: true }));
    run.recorder.update(WAITING);
    assert.equal(run.calls.length, 1);
    run.pass(60_000);
    // The save hangs; that is a problem too, but the incomplete reading of a character that left is none.
    assert.equal(run.recorder.failing(), true);
  });

  it("reports a publication that stays unreadable, but no map load", () => {
    const run = harness();
    run.recorder.update(WAITING);
    run.pass(60_000);
    assert.equal(run.recorder.failing(), false);
    run.recorder.update({ status: "waiting", reason: "snapshot" });
    run.pass(60_000);
    assert.equal(run.recorder.failing(), true);
    run.recorder.update(WAITING);
    assert.equal(run.recorder.failing(), false);
  });

  it("reports only a lasting problem, until a save works", async () => {
    const run = harness();
    run.recorder.update(ready([item(1, 0)], { overflow: true }));
    await run.fire();
    assert.equal(run.recorder.failing(), false);
    run.pass(60_000);
    assert.equal(run.recorder.failing(), true);
    run.recorder.update(ready([item(1, 0)]));
    await run.fire();
    assert.equal(run.recorder.failing(), false);
  });
});
