/** The Inventory contract: strict input, merged stacks, filters and the copied text. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseItemPictureRoute } from "../../src/shared/contracts.ts";
import {
  characterNames, filterInventory, goldTotal, inventoryGold, inventoryJson, inventoryTiles, isStorageBag, parseInventoryCopy, parseInventoryDocument, parseInventoryObservation, savedGroups,
  type InventoryDocument, type ItemGroup, type SavedItem,
} from "../../src/shared/inventory.ts";

const MONK = "0123456789abcdef";
const AXE_MAN = "fedcba9876543210";
const item = (more: Partial<SavedItem> = {}): SavedItem => ({
  bag: 1, slot: 0, modelId: 948, type: 11, quantity: 1, stackable: false, name: "Item", details: [], rarity: "common",
  value: 5, profession: 0, customized: false, dye: [0, 0, 0], picture: 100, ...more,
});
const iron = (bag: number, quantity: number, name = "Iron Ingots") => item({ bag, quantity, name, stackable: true });
const document: InventoryDocument = {
  formatVersion: 1,
  storage: { seenAt: "2026-12-28T17:00:00.000Z", gold: 5_000, items: [iron(6, 250), item({ bag: 8, type: 27, name: "Zodiac Sword", details: [["basic", "Health"], ["rare", " +30"]], rarity: "rare" })] },
  characters: {
    [MONK]: { seenAt: "2026-12-28T18:00:00.000Z", preSearing: false, accord: false, gold: 120, items: [iron(1, 1, "Iron Ingot"), item({ bag: 22, type: 26, name: "Bo Staff" })] },
    [AXE_MAN]: { seenAt: "2026-12-27T18:00:00.000Z", preSearing: false, accord: false, gold: null, items: [item({ type: 29, name: "Salvage Kit" }), item({ slot: 1, type: 29, name: "Salvage Kit" })] },
  },
};
const ownerName = (key: string | null) => key === null ? "Storage" : key === MONK ? "Test Monk" : "Test Axe";
const all = { query: "", owner: null, place: null, type: null, rarities: [], group: null };

describe("Inventory tiles", () => {
  it("merges stacks across characters and storage, and nothing else", () => {
    const tiles = inventoryTiles(document);
    assert.deepEqual(tiles.map(({ item: { name }, quantity, places }) => [name, quantity, places.length]), [
      ["Zodiac Sword", 1, 1], ["Bo Staff", 1, 1], ["Iron Ingots", 251, 2], ["Salvage Kit", 1, 1], ["Salvage Kit", 1, 1],
    ]);
  });

  it("keeps two stacks of one model with other dyes apart", () => {
    const dyed = { ...document, characters: {}, storage: { seenAt: "2026-12-28T17:00:00.000Z", gold: 5_000, items: [
      item({ stackable: true, type: 10, dye: [0, 2, 0] }), item({ slot: 1, stackable: true, type: 10, dye: [0, 3, 0] }),
    ] } };
    assert.equal(inventoryTiles(dyed).length, 2);
  });

  it("keeps the items of Pre-Searing characters apart", () => {
    const tiles = inventoryTiles({ ...document, characters: { ...document.characters,
      [AXE_MAN]: { seenAt: "2026-12-27T18:00:00.000Z", preSearing: true, accord: false, gold: 7, items: [iron(1, 7)] } } });
    const quantities = (group: ItemGroup | null) => filterInventory(tiles, { ...all, query: "iron", group }, ownerName).map((tile) => tile.quantity);
    assert.deepEqual([quantities("pre-searing"), quantities("world"), quantities(null).length], [[7], [251], 2]);
  });

  it("names only the groups that hold a character", () => {
    const [monk] = Object.values(document.characters);
    const groups = (...flags: readonly (readonly [boolean, boolean])[]) => savedGroups({ formatVersion: 1, storage: null,
      characters: Object.fromEntries(flags.map(([preSearing, accord], index) => [`${index}`, { ...monk!, preSearing, accord }])) });
    assert.deepEqual(groups(), []);
    assert.deepEqual(groups([false, true]), ["accord"]);
    assert.deepEqual(groups([true, true], [false, true], [true, false], [false, false]), ["world", "pre-searing", "accord", "accord-pre-searing"]);
  });

  it("counts only the places that pass the filter", () => {
    const tiles = inventoryTiles(document);
    const names = (filter: Parameters<typeof filterInventory>[1]) =>
      filterInventory(tiles, filter, ownerName).map((tile) => `${tile.item.name} ${tile.quantity}`);
    assert.deepEqual(names({ ...all, owner: MONK }), ["Bo Staff 1", "Iron Ingots 1"]);
    assert.deepEqual(names({ ...all, place: "storage" }), ["Zodiac Sword 1", "Iron Ingots 250"]);
    assert.deepEqual(names({ ...all, place: "equipped" }), ["Bo Staff 1"]);
    assert.deepEqual(names({ ...all, type: "weapon" }), ["Zodiac Sword 1", "Bo Staff 1"]);
    assert.deepEqual(names({ ...all, type: 26 }), ["Bo Staff 1"]);
    assert.deepEqual(names({ ...all, type: "weapon", rarities: ["rare", "unique"] }), ["Zodiac Sword 1"]);
    assert.deepEqual(names({ ...all, query: "health sword" }), ["Zodiac Sword 1"]);
    assert.deepEqual(names({ ...all, query: "test axe" }), ["Salvage Kit 1", "Salvage Kit 1"]);
    assert.deepEqual(names({ ...all, query: "nothing like this" }), []);
  });

  it("gives characters without a name different ones", () => {
    const names = characterNames(["abcd1000", "abcd2000", "ffff0000", "eeee0000"], new Map([["eeee0000", "Test Monk"]]));
    assert.deepEqual(["abcd1000", "abcd2000", "ffff0000", "eeee0000"].map((key) => names.get(key)),
      ["Character abcd1", "Character abcd2", "Character ffff", "Test Monk"]);
  });

  it("refuses picture addresses out of range", () => {
    assert.deepEqual(parseItemPictureRoute("item-pictures/100-65535.bmp"), { fileId: 100, dyes: 65_535 });
    for (const path of ["item-pictures/100-65536.bmp", "item-pictures/4294967296-0.bmp", "item-pictures/../1-0.bmp", "item-pictures/1.bmp"]) {
      assert.equal(parseItemPictureRoute(path), null);
    }
  });

  it("adds up the known gold of the chosen places", () => {
    const early = { ...document, characters: { ...document.characters, [AXE_MAN]: { ...document.characters[AXE_MAN]!, preSearing: true, gold: 7 } } };
    const total = (filter: Partial<Parameters<typeof inventoryGold>[1]>) => goldTotal(inventoryGold(early, { ...all, ...filter }));
    assert.deepEqual([total({}), total({ group: "world" }), total({ group: "pre-searing" }), total({ owner: MONK })], [5_127, 5_120, 7, 120]);
    assert.deepEqual([total({ place: "carried" }), total({ place: "storage" }), total({ place: "equipped" })], [127, 5_000, 0]);
    // An amount that could not be read is left out, not counted as zero.
    assert.deepEqual(inventoryGold(document, all).map(({ owner }) => owner), [MONK, null]);
  });

  it("copies readable JSON with names only the page knows", () => {
    const tiles = filterInventory(inventoryTiles(document), { ...all, query: "iron" }, ownerName);
    const copied = JSON.parse(inventoryJson(tiles, inventoryGold(document, all), document, ownerName)) as Record<string, unknown>;
    assert.deepEqual(copied, {
      savedAt: { "Test Monk": "2026-12-28T18:00:00.000Z", Storage: "2026-12-28T17:00:00.000Z" },
      gold: { total: 5_120, places: { "Test Monk": 120, Storage: 5_000 } },
      items: [{
        name: "Iron Ingots", quantity: 251, type: "Material", rarity: "common", details: null, profession: null, valueEach: 5, customized: false,
        places: [
          { owner: "Test Monk", location: "Backpack", slot: 1, quantity: 1 },
          { owner: "Storage", location: "Material Storage", slot: 1, quantity: 250 },
        ],
      }],
    });
    assert.throws(() => parseInventoryCopy(""));
    assert.throws(() => parseInventoryCopy({}));
  });

  it("copies the saved enhance rarity as magical and keeps an unknown one null", () => {
    const saved = parseInventoryDocument({ ...document, characters: {}, storage: { ...document.storage, items: [
      item({ name: "Blue Shield", type: 24, rarity: "enhance" }), item({ slot: 1, name: "Odd Trophy", type: 30, rarity: null }),
    ] } });
    const copied = JSON.parse(inventoryJson(inventoryTiles(saved), [], saved, ownerName)) as { items: { name: string; rarity: string | null }[] };
    assert.deepEqual(copied.items.map(({ name, rarity }) => [name, rarity]), [["Blue Shield", "magical"], ["Odd Trophy", null]]);
  });
});

describe("Inventory input", () => {
  const observed = {
    characterKey: MONK, sex: null, preSearing: false, accord: null, gold: { character: 120, storage: 5_000 }, storage: [6, 8],
    items: [{ bag: 1, slot: 3, modelFile: 0x8000_1234, modelId: 399, type: 27, dye: [2, 3, 4], value: 250, interaction: 1,
      quantity: 1, profession: 0, customized: false, name: [0x8101], info: [] }],
  };

  it("accepts the exact observation and refuses every other shape", () => {
    assert.deepEqual(parseInventoryObservation(observed), observed);
    const [entry] = observed.items;
    for (const bad of [
      null, [], { ...observed, extra: 1 }, { ...observed, characterKey: "Test Monk" }, { ...observed, sex: "other" },
      { ...observed, storage: 1 }, { ...observed, storage: [1] }, { ...observed, preSearing: null }, { ...observed, accord: 1 }, { ...observed, gold: 5 }, { ...observed, gold: { character: -1, storage: 0 } }, { ...observed, items: Array.from({ length: 641 }, () => entry) },
      ...[{ bag: 0 }, { bag: 23 }, { slot: -1 }, { quantity: 1.5 }, { dye: [1, 2] }, { dye: [1, 2, 3, 4] }, { name: [0x1_0000] }, { info: "text" }]
        .map((change) => ({ ...observed, items: [{ ...entry, ...change }] })),
    ]) assert.throws(() => parseInventoryObservation(bad), TypeError);
  });

  it("reads its own document back and refuses a changed one", () => {
    assert.deepEqual(parseInventoryDocument(JSON.parse(JSON.stringify(document))), document);
    for (const bad of [{ ...document, formatVersion: 2 }, { ...document, characters: { "Test Monk": document.characters[MONK] } },
      { ...document, storage: { seenAt: "yesterday", gold: 0, items: [] } }, { ...document, storage: { seenAt: "2026-12-28", gold: 0, items: [{ name: "x" }] } },
      { ...document, storage: { ...document.storage, gold: 1_000_001 } }]) {
      assert.throws(() => parseInventoryDocument(bad), TypeError);
    }
  });

  it("knows the storage every character shares", () => {
    assert.deepEqual([1, 5, 6, 7, 8, 21, 22].filter(isStorageBag), [6, 8, 21]);
  });
});
