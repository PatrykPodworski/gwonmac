/** Saved items on disk: one character at a time, shared storage, delete and recovery. */
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { InventoryStore } from "../../src/main/core/inventory-store.ts";
import { EMPTY_INVENTORY, type SavedItem } from "../../src/shared/inventory.ts";
import { travelCharacterKey } from "../../src/shared/travel-history.ts";

const item = (bag: number, name: string): SavedItem => ({
  bag, slot: 0, modelId: 1, type: 11, quantity: 1, stackable: false, name, details: [], rarity: null,
  value: 0, profession: 0, customized: false, dye: [0, 0, 0], picture: null,
});
const first = travelCharacterKey("0000000000000001");
const second = travelCharacterKey("0000000000000002");

test("the store keeps the other characters, and storage the game did not load", async (context) => {
  const root = await mkdtemp(path.join(tmpdir(), "gwonmac-inventory-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  const file = path.join(root, "inventory.json");
  const store = new InventoryStore();
  assert.deepEqual(await store.get(file), EMPTY_INVENTORY);

  await Promise.all([
    store.record(file, { characterKey: first, preSearing: false, accord: false, gold: { character: 40, storage: 900 }, storage: [8] }, [item(1, "Kit"), item(8, "Sword")], 0, "2026-12-28T10:00:00.000Z"),
    store.record(file, { characterKey: second, preSearing: true, accord: null, gold: { character: 5, storage: 0 }, storage: [] }, [item(22, "Staff")], 0, "2026-12-28T11:00:00.000Z"),
  ]);
  const saved = await store.get(file);
  assert.deepEqual(saved.storage?.items.map(({ name }) => name), ["Sword"]);
  assert.equal(saved.storage?.seenAt, "2026-12-28T10:00:00.000Z");
  assert.deepEqual(Object.values(saved.characters).map(({ items }) => items.map(({ name }) => name)), [["Kit"], ["Staff"]]);
  // The second character had no storage loaded, so its zero does not replace the amount.
  assert.deepEqual([saved.storage?.gold, ...Object.values(saved.characters).map(({ gold }) => gold)], [900, 40, 5]);

  await store.record(file, { characterKey: first, preSearing: false, accord: null, gold: null, storage: [8] }, [], 0, "2026-12-28T12:00:00.000Z");
  const emptied = await store.get(file);
  // A mode that could not be read keeps the known one, and counts as none for a new character.
  assert.deepEqual([emptied.characters[first]?.accord, emptied.characters[second]?.accord], [false, false]);
  // It also leaves the shared storage alone, and an unreadable amount keeps the known one.
  assert.deepEqual([emptied.storage?.items.map(({ name }) => name), emptied.characters[first]?.items], [["Sword"], []]);
  assert.deepEqual([emptied.storage?.gold, emptied.characters[first]?.gold], [900, 40]);

  await store.clear(file);
  await store.clear(file);
  assert.deepEqual([await store.get(file), await readdir(root)], [EMPTY_INVENTORY, []]);
});

test("a file that cannot be read is set aside", async (context) => {
  const root = await mkdtemp(path.join(tmpdir(), "gwonmac-inventory-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  const file = path.join(root, "inventory.json");
  await writeFile(file, "{\"formatVersion\":1}");
  assert.deepEqual(await new InventoryStore().get(file), EMPTY_INVENTORY);
  const [backup] = await readdir(root);
  assert.match(backup!, /^inventory\.json\.corrupt-/u);
  assert.equal(await readFile(path.join(root, backup!), "utf8"), "{\"formatVersion\":1}");
});

const world = { characterKey: first, preSearing: false, accord: false, gold: null };
async function temporary(context: { after(run: () => Promise<void>): void }) {
  const root = await mkdtemp(path.join(tmpdir(), "gwonmac-inventory-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  return { root, file: path.join(root, "inventory.json"), store: new InventoryStore() };
}

test("only loaded storage bags are replaced, and only by characters that share them", async (context) => {
  const { file, store } = await temporary(context);
  const names = async () => (await store.get(file)).storage?.items.map(({ name }) => name);
  await store.record(file, { ...world, storage: [6, 8] }, [item(6, "Iron"), item(8, "Sword")], 0, "2026-12-28T10:00:00.000Z");
  await store.record(file, { ...world, storage: [6] }, [item(6, "Wood")], 0, "2026-12-28T11:00:00.000Z");
  assert.deepEqual(await names(), ["Sword", "Wood"]);
  assert.equal((await store.get(file)).storage?.seenAt, "2026-12-28T10:00:00.000Z");
  await store.record(file, { ...world, characterKey: second, accord: true, storage: [8] }, [], 0);
  // Neither a known character nor a new one writes the storage while its mode cannot be read.
  await store.record(file, { ...world, characterKey: second, accord: null, storage: [8] }, [], 0);
  await store.record(file, { ...world, characterKey: travelCharacterKey("0000000000000009"), accord: null, storage: [8] }, [], 0);
  assert.equal((await store.get(file)).characters[second]?.accord, true);
  assert.deepEqual(await names(), ["Sword", "Wood"]);
});

test("a delete wins over a save that started before it, and takes the copies set aside", async (context) => {
  const { root, file, store } = await temporary(context);
  await writeFile(file, "broken");
  const before = store.version(file, first);
  await store.get(file);
  assert.equal((await readdir(root)).length, 1);
  await store.clear(file);
  await store.record(file, { ...world, storage: [] }, [item(1, "Kit")], before);
  assert.deepEqual(await readdir(root), []);
  await store.record(file, { ...world, storage: [] }, [item(1, "Kit")]);
  assert.deepEqual(await readdir(root), ["inventory.json"]);
  // Off and on again while a save was under way: its reading is from before.
  const pending = store.version(file, first);
  store.dropPending();
  await store.record(file, { ...world, storage: [] }, [item(1, "Axe")], pending);
  assert.deepEqual((await store.get(file)).characters[first]?.items.map(({ name }) => name), ["Kit"]);
});

test("removing a character keeps the storage and all others, and wins over its save that was under way", async (context) => {
  const { file, store } = await temporary(context);
  const saved = async () => {
    const { storage, characters } = await store.get(file);
    return [storage?.gold, storage?.items.map(({ name }) => name), Object.entries(characters).map(([key, { items }]) => [key, items.map(({ name }) => name)])];
  };
  await store.record(file, { ...world, gold: { character: 40, storage: 900 }, storage: [8] }, [item(1, "Kit"), item(8, "Sword")]);
  await store.record(file, { ...world, characterKey: second, storage: [] }, [item(1, "Axe")]);
  const removed = store.version(file, first);
  const other = store.version(file, second);
  await store.remove(file, first);
  assert.deepEqual(await saved(), [900, ["Sword"], [[second, ["Axe"]]]]);

  await store.record(file, { ...world, storage: [8] }, [item(1, "Kit"), item(8, "Bow")], removed);
  assert.deepEqual(await saved(), [900, ["Sword"], [[second, ["Axe"]]]]);
  // The save of another character that was under way is still written.
  await store.record(file, { ...world, characterKey: second, storage: [] }, [item(1, "Staff")], other);
  assert.deepEqual(await saved(), [900, ["Sword"], [[second, ["Staff"]]]]);
  // Played again, the character is saved again.
  await store.record(file, { ...world, storage: [] }, [item(1, "Kit")]);
  assert.deepEqual((await saved())[2], [[second, ["Staff"]], [first, ["Kit"]]]);
});

test("a removed character frees its place", async (context) => {
  const { file, store } = await temporary(context);
  const key = (index: number) => travelCharacterKey(index.toString(16).padStart(16, "0"));
  for (let index = 0; index < 64; index += 1) await store.record(file, { ...world, characterKey: key(index), storage: [] }, []);
  const next = { ...world, characterKey: key(64), storage: [] };
  await assert.rejects(store.record(file, next, []), /saved character limit/u);
  await store.remove(file, key(7));
  await store.record(file, next, []);
  const keys = Object.keys((await store.get(file)).characters);
  assert.deepEqual([keys.length, keys.includes(key(7)), keys.includes(key(64))], [64, false, true]);
});

test("a save that the reader would refuse keeps the saved file", async (context) => {
  const { root, file, store } = await temporary(context);
  await store.record(file, { ...world, storage: [] }, [item(1, "Kit")]);
  await assert.rejects(store.record(file, { ...world, storage: [] }, [item(1, "x".repeat(2_000))]), /name is invalid/u);
  assert.deepEqual((await store.get(file)).characters[first]?.items.map(({ name }) => name), ["Kit"]);
  assert.deepEqual(await readdir(root), ["inventory.json"]);
});
