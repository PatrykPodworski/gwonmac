/** The Hub's item search: which rows it lists, in what order, and what they open. */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { createInventoryPage } from "../../src/renderer/inventory-page.ts";
import type { HubRow, HubSource, HubViewAction } from "../../src/shared/hub.ts";
import type { InventoryViewOptions } from "../../src/shared/inventory-view.ts";
import type { InventoryDocument, SavedItem } from "../../src/shared/inventory.ts";

type Input = Parameters<typeof createInventoryPage>[0];
type View = Parameters<Input["hub"]["showView"]>[1];

const item = (bag: number, slot: number, type: number, name: string, more: Partial<SavedItem> = {}): SavedItem => ({
  bag, slot, modelId: type, type, quantity: 1, stackable: false, name, details: [], rarity: "common",
  value: 0, profession: 0, customized: false, dye: [0, 0, 0], picture: null, ...more,
});
const iron = (bag: number, quantity: number) => item(bag, 9, 11, "Iron Ingots", { quantity, stackable: true, picture: 100 });
const character = (items: readonly SavedItem[], preSearing = false, accord = false) =>
  ({ seenAt: "2026-12-28T18:00:00.000Z", preSearing, accord, gold: 0, items });
const document: InventoryDocument = {
  formatVersion: 1,
  storage: { seenAt: "2026-12-28T17:00:00.000Z", gold: 0, items: [iron(6, 250), item(8, 0, 27, "Zodiac Blade", { details: [["basic", "Requires 9 Swordsmanship"]] }),
    ...Array.from({ length: 12 }, (_, slot) => item(9, slot, 30, `Trophy ${slot}`))] },
  characters: { "0000000000000001": character([iron(1, 8), item(1, 0, 27, "Fiery Sword")]), "0000000000000002": character([iron(1, 3)], true),
    "0000000000000003": character([iron(1, 40), item(1, 0, 27, "Accord Sword")], false, true) },
};

const original = Object.getOwnPropertyDescriptor(globalThis, "window");
let page: ReturnType<typeof createInventoryPage>;
let source: HubSource;
let recording: "on" | "failing" | "unavailable";
let view: View | null = null;
let saved: InventoryDocument;
const calls: string[] = [];
let playing: string | null;
let characterChanged = () => {};
const play = (key: string | null) => { playing = key; characterChanged(); };
const opened: InventoryViewOptions[] = [];
const task = { live: () => true, progress() {}, done() {} };

beforeEach(async () => {
  const names = new Map([["0000000000000001", "Test Monk"]]);
  Object.defineProperty(globalThis, "window", { configurable: true, value: Object.assign(new EventTarget(), {
    gwToolsSettings: () => ({ gwonmacTools: true, inventoryEnabled: true }),
    gwCharacterList: { subscribe: () => () => {}, state: { status: "ready", characters: [...names].map(([characterKey, name]) => ({ characterKey, name })) } },
  }) });
  recording = "on";
  saved = document;
  playing = "0000000000000001";
  page = createInventoryPage({
    recording: () => recording,
    player: { key: () => playing, subscribe: (listener) => { characterChanged = listener; return () => { characterChanged = () => {}; }; } },
    hub: { attach: (next: HubSource) => { source = next; return () => {}; }, showView: (_title: string, next: View) => { view = next; }, notify: (message: string) => { calls.push(message); },
      direct: (_destination: string, open: () => void) => open() } as unknown as Input["hub"],
    onForget: (key) => { calls.push(`forget ${key ?? "all"}`); },
    native: { inventory: {
      get: async () => saved,
      clear: async () => { calls.push("clear"); saved = { formatVersion: 1, storage: null, characters: {} }; },
      remove: async (key: string) => {
        calls.push(`remove ${key}`);
        saved = { ...saved, characters: Object.fromEntries(Object.entries(saved.characters).filter(([each]) => each !== key)) };
      },
    } } as unknown as Input["native"],
    load: async () => ((_target: unknown, options: InventoryViewOptions) => { opened.push(options); return { dispose() {} }; }) as unknown as Awaited<ReturnType<Input["load"]>>,
  });
  source.setVisible(true);
  await new Promise((resolve) => setImmediate(resolve));
});
afterEach(() => {
  page.dispose();
  view = null;
  opened.length = 0;
  calls.length = 0;
  if (original) Object.defineProperty(globalThis, "window", original);
  else Reflect.deleteProperty(globalThis, "window");
});

const titles = (query: string) => source.search(query).map(({ title }) => title);
async function open(row: HubRow): Promise<InventoryViewOptions> {
  void row.navigate!(task);
  return mountOpened();
}
/** Mounts the page that is open in the Hub: a new one, or again as Back does. */
async function mountOpened(): Promise<InventoryViewOptions> {
  const element = () => ({ append() {}, remove() {}, setAttribute() {}, focus() {} });
  view!({ ...element(), ownerDocument: { createElement: element } } as unknown as HTMLElement, () => {}, { primary() {}, secondary() {}, openActions() {} });
  await new Promise((resolve) => setImmediate(resolve));
  return opened.at(-1)!;
}

/** Mounts the page that asks, and gives its text and its named primary action. */
function question() {
  const texts: string[] = [];
  let primary: HubViewAction | null = null;
  const element = () => ({ append() {}, remove() {}, setAttribute() {}, set textContent(value: string) { texts.push(value); }, get textContent() { return texts.at(-1) ?? ""; } });
  view!({ ...element(), ownerDocument: { createElement: element } } as unknown as HTMLElement, () => { calls.push("back"); },
    { primary: (action) => { primary = action; }, secondary() {}, openActions() {} });
  return { texts, primary: primary as HubViewAction | null };
}

describe("Inventory deletes", () => {
  it("removes one character after a question that names it", async () => {
    const { host } = await open(source.search("inventory")[0]!);
    host.askRemove("0000000000000001", "Test Monk");
    const { texts, primary } = question();
    assert.deepEqual(calls, []);
    assert.equal(texts[0], "Remove Test Monk from Inventory?");
    assert.match(texts[1]!, /^The saved items and gold of Test Monk go from this Mac\..*storage.*other characters.*comes back/u);
    assert.deepEqual([primary?.label, primary?.destructive, primary?.armed], ["Remove character", true, true]);
    await primary!.run(task);
    // The recorder forgets first, so no reading from before is sent after the removal.
    assert.deepEqual(calls, ["forget 0000000000000001", "remove 0000000000000001", "back", "Removed Test Monk."]);
    assert.deepEqual(titles("item fiery"), []);
    assert.deepEqual(titles("item sword"), ["Accord Sword", "Zodiac Blade"]);
  });

  it("deletes everything", async () => {
    const { host } = await open(source.search("inventory")[0]!);
    host.askClear();
    await question().primary!.run(task);
    assert.deepEqual(calls, ["forget all", "clear", "back", "Deleted the saved items."]);
    assert.deepEqual(titles("item sword"), []);
  });
});

describe("Hub item search", () => {
  it("lists the stacks of every group with their holders, the world first", () => {
    assert.deepEqual(source.search("inv iron").map(({ title, detail, icon }) => [title, detail, icon]), [
      ["Iron Ingots × 258", "Material · Test Monk, Material Storage", "gw://app/item-pictures/100-0.bmp"],
      ["Iron Ingots × 3", "Pre-Searing · Material · Character 0000000000000002", "gw://app/item-pictures/100-0.bmp"],
      ["Iron Ingots × 40", "Accord · Material · Character 0000000000000003", "gw://app/item-pictures/100-0.bmp"],
    ]);
  });

  it("answers only its own word, and an empty search with the page", () => {
    assert.deepEqual(titles("iron"), []);
    assert.deepEqual(titles("inventory"), ["Inventory"]);
    assert.deepEqual(titles("item "), ["Open Inventory"]);
    assert.deepEqual(titles("item nothing like this"), []);
  });

  it("puts a matching name before matching details, and cuts a long list", () => {
    assert.deepEqual(titles("item sword"), ["Fiery Sword", "Accord Sword", "Zodiac Blade"]);
    const rows = titles("item trophy");
    assert.deepEqual([rows.length, rows.at(-1)], [9, "All 12 items"]);
  });

  it("opens the page with the search, the group and the item", async () => {
    const row = source.search("item Iron")[2]!;
    const { resume, reveal } = await open(row);
    assert.equal(reveal, true);
    assert.deepEqual([resume?.query, resume?.group, resume?.selected], ["Iron", "accord", row.id.slice("item:".length)]);
  });

  it("stays reachable when this game version's items cannot be read", () => {
    recording = "unavailable";
    assert.match(source.search("inventory")[0]!.detail!, /does not work/u);
    assert.deepEqual(titles("item fiery"), ["Fiery Sword"]);
  });

  it("opens for the shortcut and /inv, until it is disposed", () => {
    const claimed = () => { const event = new Event("gw:inventory-open", { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; };
    assert.equal(claimed(), true);
    page.dispose();
    assert.equal(claimed(), false);
  });
});

describe("Inventory world", () => {
  const openPlain = () => open(source.lookup!("inventory")!);

  it("keeps a picked world on every later page until the character changes", async () => {
    const { host } = await openPlain();
    host.pickGroup("accord");
    assert.equal((await openPlain()).host.pickedGroup(), "accord");
    // A map load has no character, and the same one comes back.
    play(null);
    play("0000000000000001");
    assert.deepEqual([host.currentCharacter(), host.pickedGroup()], ["0000000000000001", "accord"]);
    play("0000000000000002");
    assert.deepEqual([host.currentCharacter(), host.pickedGroup()], ["0000000000000002", null]);
    play("0000000000000001");
    assert.equal(host.pickedGroup(), null);
  });

  it("tells an open page about the new character", async () => {
    const { host } = await openPlain();
    const seen: (string | null)[] = [];
    host.subscribe(() => { seen.push(host.currentCharacter()); });
    play("0000000000000003");
    play(null);
    assert.deepEqual(seen, ["0000000000000003"]);
  });

  it("keeps the world of a found item on the way back, until the character changes", async () => {
    const { onRemember, resume } = await open(source.search("item Iron")[2]!);
    onRemember({ ...resume!, scroll: 40 });
    assert.deepEqual((({ group, scroll }) => [group, scroll])((await mountOpened()).resume!), ["accord", 40]);
    onRemember({ ...resume!, scroll: 40 });
    play("0000000000000002");
    assert.deepEqual((({ group, scroll }) => [group, scroll])((await mountOpened()).resume!), [null, 40]);
  });
});
