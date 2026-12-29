/** Exercises the real Rust item reader with disposable native memory. */
import assert from "node:assert/strict";
import test from "node:test";
import { COMPANION_FEATURE_BITS } from "../../src/shared/companion-abi.ts";
import { createCompanionInventoryReader } from "../../src/renderer/companion-inventory-snapshot.ts";
import { ENHANCEMENT_CONFIG_WORD_COUNT } from "../../src/shared/enhancement-config.ts";
import { ADDRESSES, createKernel, installGameGraph, setConfigField } from "../fixtures/enhancements.ts";

const FEATURES = COMPANION_FEATURE_BITS.playRegionObservation | COMPANION_FEATURE_BITS.inventoryObservation;
const PUBLISH_TICKS = 60;
const AT = Object.freeze({
  items: 0x20_0000, inventory: 0x20_0200, itemArray: 0x20_0400,
  backpack: 0x20_1000, backpackSlots: 0x20_1100, equipped: 0x20_1200, equippedSlots: 0x20_1300,
  sword: 0x20_2000, armor: 0x20_2100, modifiers: 0x20_2200, name: 0x20_2300,
  quests: 0x20_3000, questName: 0x20_3400, questText: 0x20_3440,
});

function installItems(view: DataView) {
  const set = (at: number, value: number) => view.setUint32(at, value, true);
  const bag = (at: number, type: number, index: number, slots: number, capacity: number) => {
    set(at, type); set(at + 4, index); set(at + 0x10, 1); set(at + 0x18, slots); set(at + 0x20, capacity);
    set(AT.inventory + (index + 1) * 4, at);
  };
  const item = (at: number, id: number, bagAt: number, slots: number, slot: number) => {
    set(at, id); set(at + 0x0c, bagAt); view.setUint8(at + 0x50, slot);
    set(slots + slot * 4, at); set(AT.itemArray + id * 4, at);
  };
  set(ADDRESSES.game + 0x40, AT.items);
  set(AT.items + 0xb8, AT.itemArray); set(AT.items + 0xc0, 32); set(AT.items + 0xf8, AT.inventory);
  bag(AT.backpack, 1, 0, AT.backpackSlots, 20);
  bag(AT.equipped, 2, 21, AT.equippedSlots, 9);
  item(AT.sword, 5, AT.backpack, AT.backpackSlots, 3);
  item(AT.armor, 9, AT.equipped, AT.equippedSlots, 2);
  set(AT.sword + 0x10, AT.modifiers); set(AT.sword + 0x14, 2);
  set(AT.modifiers, 0x2408_0102); set(AT.modifiers + 4, 0xa7a8_0f16);
  set(AT.sword + 0x1c, 0x8000_1234); set(AT.sword + 0x20, 0x0403_021b); set(AT.sword + 0x2c, 399);
  view.setUint16(AT.sword + 0x24, 250, true); view.setUint16(AT.sword + 0x4c, 1, true);
  set(AT.sword + 0x34, AT.name);
  [0x8101, 0x1234, 0x0a0b].forEach((unit, index) => view.setUint16(AT.name + index * 2, unit, true));
}

async function fixture(configure: (config: Uint32Array) => void = () => {}) {
  const kernel = await createKernel({ partyDetail: true });
  installGameGraph(kernel.view);
  installItems(kernel.view);
  configure(new Uint32Array(kernel.memory.buffer, ADDRESSES.config, ENHANCEMENT_CONFIG_WORD_COUNT));
  assert.equal(kernel.init({ features: FEATURES }), 1);
  const read = createCompanionInventoryReader();
  return {
    kernel,
    observe() {
      for (let tick = 0; tick < PUBLISH_TICKS; tick += 1) kernel.tick();
      return read(kernel.memory.buffer, ADDRESSES.inventory);
    },
  };
}

test("the item reader publishes bags, equipment, modifiers and encoded names", async () => {
  const state = (await fixture()).observe();
  assert.equal(state.status, "ready");
  if (state.status !== "ready") return;
  assert.deepEqual([state.mapId, state.rejected, state.overflow], [133, 0, false]);
  assert.match(state.characterKey, /^[0-9a-f]{16}$/u);
  assert.deepEqual(state.bags.map(({ bag, type, capacity }) => [bag, type, capacity]), [[1, 1, 20], [22, 2, 9]]);
  assert.equal(state.items.length, 2);
  const [sword, armor] = state.items;
  assert.deepEqual(
    [sword!.itemId, sword!.bag, sword!.slot, sword!.modelFile, sword!.modelId, sword!.type, sword!.value, sword!.quantity],
    [5, 1, 3, 0x8000_1234, 399, 0x1b, 250, 1],
  );
  assert.deepEqual(sword!.dye, [2, 3, 4]);
  assert.deepEqual(sword!.checks, { bag: true, slot: true, itemArray: true });
  assert.deepEqual(sword!.modifiers, [0x2408_0102, 0xa7a8_0f16]);
  assert.deepEqual(sword!.name, [0x8101, 0x1234, 0x0a0b]);
  assert.deepEqual([armor!.bag, armor!.slot, armor!.modifiers, armor!.name], [22, 2, [], []]);
});

test("the account's record of the character names the body shape for armor pictures", async () => {
  const { kernel, observe } = await fixture((config) => {
    setConfigField(config, "characterArrayPointer", ADDRESSES.characterArrayPointer);
    setConfigField(config, "characterArrayCount", ADDRESSES.characterArrayCount);
  });
  const sex = () => {
    const state = observe();
    return state.status === "ready" ? [state.sex, state.items.length] : null;
  };
  kernel.view.setUint32(ADDRESSES.characterArrayPointer, 0, true);
  assert.deepEqual(sex(), [null, 2]);
  const record = ADDRESSES.characterRecordBuffer + 0x84;
  kernel.view.setUint32(ADDRESSES.characterArrayPointer, ADDRESSES.characterRecordBuffer, true);
  kernel.view.setUint32(ADDRESSES.characterArrayCount, 2, true);
  // The same identity as the character in the world.
  for (let at = 0; at < 16; at += 4) {
    kernel.view.setUint32(record + 8 + at, kernel.view.getUint32(ADDRESSES.character + 0x64 + at, true), true);
  }
  kernel.view.setUint32(record + 0x48, 0x0030_0001, true);
  assert.deepEqual(sex(), ["female", 2]);
  kernel.view.setUint32(record + 0x48, 0x0030_0002, true);
  assert.deepEqual(sex(), ["male", 2]);
  const accord = () => { const state = observe(); return state.status === "ready" ? state.accord : undefined; };
  assert.equal(accord(), false);
  kernel.view.setUint32(record + 0x5c, 1 << 17, true);
  assert.equal(accord(), true);
  kernel.view.setUint32(ADDRESSES.characterArrayPointer, 0, true);
  assert.equal(accord(), null);
});

test("a reading says whether the character is still before the Searing", async () => {
  const { kernel, observe } = await fixture();
  const first = observe();
  assert.ok(first.status === "ready" && !first.preSearing);
  kernel.view.setUint32(ADDRESSES.areaInfo + first.mapId * 0x7c + 8, 7, true);
  const second = observe();
  assert.ok(second.status === "ready" && second.preSearing);
});

test("gold is published, and an impossible amount is unknown", async () => {
  const { kernel, observe } = await fixture();
  const gold = () => {
    const state = observe();
    return state.status === "ready" ? [state.gold, state.items.length] : null;
  };
  kernel.view.setUint32(AT.inventory + 0x90, 100_000, true);
  kernel.view.setUint32(AT.inventory + 0x94, 1_000_000, true);
  assert.deepEqual(gold(), [{ character: 100_000, storage: 1_000_000 }, 2]);
  kernel.view.setUint32(AT.inventory + 0x90, 100_001, true);
  assert.deepEqual(gold(), [null, 2]);
});

test("an unchanged inventory keeps its decoded items while the sequence advances", async () => {
  const { kernel, observe } = await fixture();
  const first = observe();
  const second = observe();
  assert.ok(first.status === "ready" && second.status === "ready");
  assert.notEqual(first.sequence, second.sequence);
  assert.equal(first.items, second.items);
  kernel.view.setUint16(AT.sword + 0x4c, 2, true);
  const changed = observe();
  assert.ok(changed.status === "ready" && changed.items !== second.items);
  assert.equal(changed.items[0]!.quantity, 2);
});

test("an unreadable item is counted and never published as an empty slot", async () => {
  const { kernel, observe } = await fixture();
  kernel.view.setUint32(AT.backpackSlots + 4 * 4, kernel.memory.buffer.byteLength - 8, true);
  const state = observe();
  assert.equal(state.status, "ready");
  if (state.status !== "ready") return;
  assert.deepEqual([state.items.length, state.rejected], [2, 1]);
});

test("an endless name is reported as overflow", async () => {
  const { kernel, observe } = await fixture();
  for (let unit = 0; unit < 600; unit += 1) kernel.view.setUint16(AT.name + unit * 2, 0x101, true);
  const state = observe();
  assert.equal(state.status, "ready");
  if (state.status !== "ready") return;
  assert.equal(state.overflow, true);
  assert.deepEqual(state.items[0]!.name, []);
});

test("a map load and a PvP map withdraw the items", async () => {
  const { kernel, observe } = await fixture();
  assert.equal(observe().status, "ready");
  kernel.view.setUint32(ADDRESSES.character + 0x23c, 2, true);
  assert.deepEqual(observe(), { status: "waiting", reason: "loading" });
  kernel.view.setUint32(ADDRESSES.character + 0x23c, 0, true);
  kernel.view.setUint32(ADDRESSES.areaInfo + 133 * 0x7c + 0x10, 1, true);
  assert.deepEqual(observe(), { status: "waiting", reason: "unavailable" });
});

function installQuests(view: DataView) {
  const set = (at: number, value: number) => view.setUint32(at, value, true);
  set(ADDRESSES.world + 0x528, 569);
  set(ADDRESSES.world + 0x52c, AT.quests); set(ADDRESSES.world + 0x530, 4); set(ADDRESSES.world + 0x534, 2);
  const quest = (row: number, id: number, state: number, mapTo: number, x: number) => {
    const at = AT.quests + row * 0x34;
    set(at, id); set(at + 4, state); set(at + 0x0c, AT.questName); set(at + 0x14, 436);
    view.setFloat32(at + 0x18, x, true); view.setFloat32(at + 0x1c, x, true); set(at + 0x28, mapTo);
  };
  quest(0, 534, 0, 898, Infinity);
  quest(1, 569, 1, 380, 944);
  set(AT.quests + 0x34 + 0x30, AT.questText);
  [0x8102, 0x4321].forEach((unit, index) => view.setUint16(AT.questName + index * 2, unit, true));
  [0x0a0c].forEach((unit, index) => view.setUint16(AT.questText + index * 2, unit, true));
}

test("the quest log is published with its selected quest", async () => {
  const { kernel, observe } = await fixture();
  installQuests(kernel.view);
  const state = observe();
  assert.equal(state.status, "ready");
  if (state.status !== "ready") return;
  assert.equal(state.questLog?.active, 569);
  assert.deepEqual(state.questLog?.quests, [
    { questId: 534, logState: 0, mapFrom: 436, mapTo: 898, marker: null,
      location: [], name: [0x8102, 0x4321], npc: [], description: [], objectives: [] },
    { questId: 569, logState: 1, mapFrom: 436, mapTo: 380, marker: { x: 944, y: 944 },
      location: [], name: [0x8102, 0x4321], npc: [], description: [], objectives: [0x0a0c] },
  ]);
  assert.equal(state.items.length, 2);
});

test("an empty quest log is distinct from one that could not be read", async () => {
  const { kernel, observe } = await fixture();
  const empty = observe();
  assert.deepEqual(empty.status === "ready" && empty.questLog, { active: null, quests: [] });
  installQuests(kernel.view);
  kernel.view.setUint32(AT.quests + 0x34, 0, true);
  const broken = observe();
  assert.equal(broken.status === "ready" && broken.questLog, null);
  assert.equal(broken.status === "ready" && broken.items.length, 2);
});

test("a client whose neighbouring world fields moved publishes no quests", async () => {
  const { kernel, observe } = await fixture((config) => setConfigField(config, "worldPartyEffects", 0x50c));
  installQuests(kernel.view);
  const state = observe();
  assert.equal(state.status === "ready" && state.questLog, null);
});
