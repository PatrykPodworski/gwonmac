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
    store.record(file, { characterKey: first, preSearing: false, accord: true, gold: { character: 40, storage: 900 }, storage: true }, [item(1, "Kit"), item(8, "Sword")], "2026-12-28T10:00:00.000Z"),
    store.record(file, { characterKey: second, preSearing: true, accord: null, gold: { character: 5, storage: 0 }, storage: false }, [item(22, "Staff")], "2026-12-28T11:00:00.000Z"),
  ]);
  const saved = await store.get(file);
  assert.deepEqual(saved.storage?.items.map(({ name }) => name), ["Sword"]);
  assert.equal(saved.storage?.seenAt, "2026-12-28T10:00:00.000Z");
  assert.deepEqual(Object.values(saved.characters).map(({ items }) => items.map(({ name }) => name)), [["Kit"], ["Staff"]]);
  // The second character had no storage loaded, so its zero does not replace the amount.
  assert.deepEqual([saved.storage?.gold, ...Object.values(saved.characters).map(({ gold }) => gold)], [900, 40, 5]);

  await store.record(file, { characterKey: first, preSearing: false, accord: null, gold: null, storage: true }, [], "2026-12-28T12:00:00.000Z");
  const emptied = await store.get(file);
  // A mode that could not be read keeps the known one, and counts as none for a new character.
  assert.deepEqual([emptied.characters[first]?.accord, emptied.characters[second]?.accord], [true, false]);
  assert.deepEqual([emptied.storage?.items, emptied.characters[first]?.items], [[], []]);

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
