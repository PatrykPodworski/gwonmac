import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HubTask, HubViewAction } from "../../../../src/shared/hub";
import type { InventorySaving, InventoryViewHost, InventoryViewResume } from "../../../../src/shared/inventory-view";
import { inventoryFixture } from "../inventory-fixture";
import InventoryView from "./InventoryView.vue";

const task: HubTask = { live: () => true, progress() {}, done() {} };

function view(input: Readonly<{ empty?: boolean; saving?: InventorySaving; resume?: InventoryViewResume; host?: Partial<InventoryViewHost> }> = {}) {
  const primary = vi.fn();
  let actions: readonly HubViewAction[] = [];
  let notify = () => {};
  const copied: string[] = [];
  const back = vi.fn();
  const remember = vi.fn();
  const host: InventoryViewHost = {
    read: async () => inventoryFixture(input.empty ?? false), saving: () => input.saving ?? "on", turnOn: vi.fn(async () => {}), rarityBorders: () => true, askClear: vi.fn(),
    currentCharacter: () => null, pickedGroup: () => null, pickGroup: vi.fn(),
    characterNames: () => new Map([["monk", "Test Monk"], ["warrior", "Test Warrior"]]), copy: async (text) => { copied.push(text); },
    subscribe: (listener) => { notify = listener; return () => {}; }, ...input.host,
  };
  const wrapper = mount(InventoryView, { attachTo: document.body, props: { options: {
    host, back, onRemember: remember, ...(input.resume ? { resume: input.resume } : {}),
    footer: { primary, secondary: (action) => { actions = action === null ? [] : "label" in action ? [action] : action; }, openActions() {} },
  } } });
  return { wrapper, host, copied, back, remember, notify: () => notify(),
    primary, get actions() { return actions; },
    run: (label: string) => actions.find((action) => action.label === label)!.run(task),
    labels: () => wrapper.findAll("[data-tile]").map((tile) => tile.attributes("aria-label")) };
}

afterEach(() => { document.body.replaceChildren(); });

describe("InventoryView", () => {
  it("merges stacks, searches and filters by character and place", async () => {
    const page = view();
    await flushPromises();
    expect(page.labels()).toContain("Iron Ingots, 313");
    await page.wrapper.get("input").setValue("iron ingots");
    expect(page.labels()).toEqual(["Iron Ingots, 313"]);
    const [owner, place] = page.wrapper.findAll("select");
    expect(owner!.findAll("option").map((option) => option.text())).toEqual([
      "All characters", "Test Monk · just now", "Test Warrior · 2 days ago"]);
    await owner!.setValue("warrior");
    expect(page.labels()).toEqual(["Iron Ingots, 8"]);
    await place!.setValue("storage");
    expect(page.labels()).toEqual(["Iron Ingots, 305"]);
    await place!.setValue("");
    await owner!.setValue("");
    await page.wrapper.get("input").setValue("");
    const type = page.wrapper.findAll("select")[2]!;
    const rarity = (name: string) => page.wrapper.findAll(".inventory-rarities button").find((button) => button.text() === name)!.trigger("click");
    await type.setValue("weapon");
    await rarity("Rare");
    await rarity("Unique");
    expect(page.labels()).toEqual(["Zodiac Sword of Fortitude", "Bo Staff of Healing"]);
    await rarity("Rare");
    expect(page.labels()).toEqual(["Bo Staff of Healing"]);
    await rarity("Unique");
    await type.setValue("27");
    expect(page.labels()).toEqual(["Zodiac Sword of Fortitude"]);
    await page.wrapper.get("input").setValue("no such item");
    expect(page.wrapper.text()).toContain("No match");
    expect(page.actions[0]).toMatchObject({ label: "Copy 0 shown as JSON", disabled: true });
  });

  it("names each rarity and keeps its colour", async () => {
    const page = view();
    await flushPromises();
    const buttons = page.wrapper.findAll(".inventory-rarities button");
    expect(buttons.map((button) => [button.text(), button.attributes("data-rarity")])).toEqual([
      ["Common", "common"], ["Magical", "enhance"], ["Uncommon", "uncommon"], ["Rare", "rare"], ["Unique", "unique"]]);
    await buttons[1]!.trigger("click");
    expect(page.labels()).toEqual(["A Shield Whose Very Long Name Does Not Fit On One Line"]);
  });

  it("resets every filter at once and keeps the search", async () => {
    const page = view();
    await flushPromises();
    const reset = () => page.wrapper.findAll("button").find((button) => button.text() === "Reset filters");
    await page.wrapper.get("input").setValue("iron ingots");
    expect(reset()).toBeUndefined();
    const [owner, place, type] = page.wrapper.findAll("select");
    await owner!.setValue("warrior");
    await place!.setValue("equipped");
    await type!.setValue("weapon");
    await page.wrapper.get(".inventory-rarities [data-rarity=rare]").trigger("click");
    expect(page.labels()).toEqual([]);
    await reset()!.trigger("click");
    expect(page.labels()).toEqual(["Iron Ingots, 313"]);
    expect(page.wrapper.findAll(".inventory-rarities [aria-pressed=true]")).toHaveLength(0);
    expect(reset()).toBeUndefined();
    expect(document.activeElement).toBe(page.wrapper.get("input").element);
  });

  it("keeps each group of characters in a list of its own", async () => {
    const page = view();
    await flushPromises();
    expect(page.labels()).not.toContain("Miniature Jade Armor");
    await page.wrapper.findAll(".ui-segment button")[1]!.trigger("click");
    expect(page.labels()).toEqual(["Iron Ingots, 3", "Miniature Jade Armor"]);
    expect(page.wrapper.findAll("select")[0]!.findAll("option").map((option) => option.text())).toEqual(["All characters", "Character 0 · 12 days ago"]);
    // Only the groups with a character, and no storage outside the world.
    expect(page.wrapper.findAll(".ui-segment button").map((button) => button.text())).toEqual(["World", "Pre-Searing", "Accord"]);
    expect(page.wrapper.findAll("select")[1]!.findAll("option").map((option) => option.text())).toEqual(["Everywhere", "Bags", "Equipped"]);
    await page.wrapper.findAll(".ui-segment button")[2]!.trigger("click");
    expect(page.labels()).toEqual(["Fiery Dragon Sword", "Iron Ingots, 40"]);
  });

  /** The fixture and one more character, in Accord Pre-Searing. */
  const everyWorld = () => {
    const fixture = inventoryFixture(false);
    return { ...fixture, characters: { ...fixture.characters, young: { ...fixture.characters.accord!, preSearing: true } } };
  };
  const world = ({ wrapper }: ReturnType<typeof view>) => wrapper.get(".ui-segment [aria-pressed=true]").text();

  it("starts on the world of the current character", async () => {
    for (const [character, name] of [["monk", "World"], ["0", "Pre-Searing"], ["accord", "Accord"], ["young", "Accord Pre-Searing"], ["not saved", "World"], [null, "World"]] as const) {
      const page = view({ host: { read: async () => everyWorld(), currentCharacter: () => character } });
      await flushPromises();
      expect([character, world(page)]).toEqual([character, name]);
      page.wrapper.unmount();
    }
  });

  it("follows a switch to another character, without the filters of the old world", async () => {
    let character = "monk";
    const page = view({ host: { currentCharacter: () => character } });
    await flushPromises();
    const [owner, place] = page.wrapper.findAll("select");
    const values = () => [owner!, place!].map((select) => (select.element as HTMLSelectElement).value);
    await owner!.setValue("warrior");
    await place!.setValue("carried");
    character = "warrior";
    page.notify();
    await flushPromises();
    expect([world(page), ...values()]).toEqual(["World", "warrior", "carried"]);
    character = "accord";
    page.notify();
    await flushPromises();
    expect([world(page), values()[0]]).toEqual(["Accord", ""]);
    expect(page.labels()).toEqual(["Fiery Dragon Sword", "Iron Ingots, 40"]);
  });

  it("moves to the world of a character when its first items are saved", async () => {
    const { accord, ...others } = inventoryFixture(false).characters;
    let characters: typeof others = others;
    const page = view({ host: { currentCharacter: () => "accord", read: async () => ({ ...inventoryFixture(false), characters }) } });
    await flushPromises();
    expect(world(page)).toBe("World");
    characters = { ...others, accord: accord! };
    page.notify();
    await flushPromises();
    expect(world(page)).toBe("Accord");
  });

  it("puts the world the player picked before the character's, and an item from a search before both", async () => {
    let picked: "pre-searing" | null = "pre-searing";
    let character = "accord";
    const host = { currentCharacter: () => character, pickedGroup: () => picked, pickGroup: vi.fn() };
    const plain = view({ host });
    await flushPromises();
    expect(world(plain)).toBe("Pre-Searing");
    await plain.wrapper.findAll(".ui-segment button")[0]!.trigger("click");
    expect(host.pickGroup).toHaveBeenCalledWith("world");
    plain.wrapper.unmount();
    expect(plain.remember).toHaveBeenCalledWith(expect.objectContaining({ group: null }));

    const found = view({ host, resume: { query: "iron", owner: null, place: null, type: null, rarities: [], group: "world", selected: null, scroll: 0 } });
    await flushPromises();
    expect(world(found)).toBe("World");
    character = "0";
    picked = null;
    found.notify();
    await flushPromises();
    expect(world(found)).toBe("Pre-Searing");
  });

  it("shows the same tooltip for the pointer and for the keyboard", async () => {
    const page = view();
    await flushPromises();
    expect(page.wrapper.find("[role=tooltip]").exists()).toBe(false);
    await page.wrapper.get("input").setValue("iron ingots");
    await page.wrapper.get("[data-tile]").trigger("pointermove");
    const tooltip = page.wrapper.get("[role=tooltip]");
    expect(tooltip.text()).toContain("Iron Ingots × 313");
    expect(tooltip.findAll("li").map((line) => line.text())).toEqual([
      "Test Warrior · Backpack · 82 days ago", "Material Storage · 2506 min ago", "Storage 1 · 556 min ago"]);
    await page.wrapper.get("[role=listbox]").trigger("pointerleave");
    expect(page.wrapper.find("[role=tooltip]").exists()).toBe(false);
    await page.wrapper.get("input").setValue("");
    await page.wrapper.get("input").trigger("keydown", { key: "ArrowRight" });
    await flushPromises();
    expect(page.wrapper.get("[aria-selected=true]").attributes("aria-label")).toBe("Zodiac Sword of Fortitude");
    expect(page.wrapper.get("[role=tooltip] [data-tone=rare]").text()).toBe("Health +30");
  });

  it("marks the active item only while the keyboard is in use", async () => {
    const page = view();
    await flushPromises();
    const active = () => page.wrapper.findAll("[data-active]").length;
    expect(active()).toBe(0);
    await page.wrapper.get("input").trigger("keydown", { key: "ArrowRight" });
    await flushPromises();
    expect(active()).toBe(1);
    expect(page.wrapper.get("[data-active]").attributes("aria-selected")).toBe("true");
    await page.wrapper.get("[data-tile]").trigger("pointermove");
    await page.wrapper.get("[data-tile]").trigger("click");
    await page.wrapper.get("[role=listbox]").trigger("focus");
    expect(active()).toBe(0);
  });

  it("hides the rarity borders when the setting is turned off", async () => {
    let borders = true;
    const page = view({ host: { rarityBorders: () => borders } });
    await flushPromises();
    expect(page.wrapper.findAll("[data-tile][data-rarity]").length).toBeGreaterThan(0);
    borders = false;
    page.notify();
    await flushPromises();
    expect(page.wrapper.findAll("[data-tile][data-rarity]")).toHaveLength(0);
  });

  it("adds up the gold of the chosen character, place and side", async () => {
    const page = view();
    await flushPromises();
    const money = (selector: string) => page.wrapper.findAll(`${selector} .money-amount`).map((amount) =>
      amount.findAll("span").map((count, index) => `${count.text()} ${amount.findAll("img")[index]!.attributes("alt")}`).join(" "));
    const total = () => money(".inventory-gold button")[0] ?? null;
    expect(total()).toBe("520 platinum 554 gold");
    await page.wrapper.get(".inventory-gold button").trigger("focus");
    expect(page.wrapper.findAll(".inventory-gold li > span:first-child").map((name) => name.text())).toEqual(["Test Monk", "Test Warrior", "Storage"]);
    expect(money(".inventory-gold li")).toEqual(["8 platinum 204 gold", "100 platinum 0 gold", "412 platinum 350 gold"]);
    const [owner, place] = page.wrapper.findAll("select");
    await owner!.setValue("warrior");
    expect(total()).toBe("100 platinum 0 gold");
    await place!.setValue("equipped");
    expect(total()).toBeNull();
    await page.wrapper.findAll(".ui-segment button")[1]!.trigger("click");
    expect(total()).toBe("61 gold");
  });

  it("copies what is shown, or everything", async () => {
    const page = view();
    await flushPromises();
    const labels = () => page.actions.map(({ label }) => label);
    expect(labels()).toEqual(["Copy all as JSON", "Delete saved items…"]);
    expect(page.primary).not.toHaveBeenCalled();
    await page.wrapper.get("input").setValue("salvage kit");
    expect(labels()).toEqual(["Copy 1 shown as JSON", "Copy all as JSON", "Delete saved items…"]);
    await page.run("Copy 1 shown as JSON");
    await page.run("Copy all as JSON");
    const [shown, all] = page.copied.map((text) => JSON.parse(text) as { items: { name: string }[] });
    expect(shown!.items.map(({ name }) => name)).toEqual(["Salvage Kit"]);
    expect(all!.items).toHaveLength(72);
  });

  it("offers to turn saving on and to delete, and reads again after a save", async () => {
    let empty = true;
    const page = view({ saving: "off", host: { read: async () => inventoryFixture(empty) } });
    await flushPromises();
    expect(page.wrapper.text()).toContain("No items saved yet");
    expect(page.actions).toEqual([]);
    empty = false;
    page.notify();
    await flushPromises();
    expect(page.wrapper.text()).toContain("Saving is off");
    const press = (text: string) => page.wrapper.findAll("button").find((button) => button.text() === text)!.trigger("click");
    await press("Turn on saving");
    await page.run("Delete saved items…");
    expect(page.host.turnOn).toHaveBeenCalledOnce();
    expect(page.host.askClear).toHaveBeenCalledOnce();
  });

  it("says when new items cannot be saved, and offers no switch for it", async () => {
    for (const [saving, words] of [["failing", "cannot be saved now"], ["unavailable", "version of Guild Wars"]] as const) {
      const page = view({ saving });
      await flushPromises();
      expect(page.wrapper.get(".inventory-banner").text()).toContain(words);
      expect(page.wrapper.find(".inventory-banner button").exists()).toBe(false);
      expect(page.labels()).toContain("Iron Ingots, 313");
      page.wrapper.unmount();
    }
  });

  it("shows letters only for the picture that failed, and tries it again with the next reading", async () => {
    const plain = inventoryFixture(false);
    const storage = plain.storage!;
    const dyed = storage.items.slice(0, 2).map((item, index) => ({ ...item, stackable: false, slot: index, picture: 100, dye: [0, index, 0] as const }));
    const page = view({ host: { read: async () => ({ ...plain, storage: { ...storage, items: dyed } }) } });
    await flushPromises();
    const pictures = () => page.wrapper.findAll("[data-tile] img").length;
    const before = pictures();
    expect(before).toBe(2);
    await page.wrapper.get("[data-tile] img").trigger("error");
    expect(pictures()).toBe(1);
    page.notify();
    await flushPromises();
    expect(pictures()).toBe(before);
  });

  it("clears the search on Escape, then goes back, and remembers its state", async () => {
    const page = view({ resume: { query: "bones", owner: null, place: "storage", type: null, rarities: [], group: "world", selected: null, scroll: 0 } });
    await flushPromises();
    expect(page.labels()).toEqual(["Bones, 170"]);
    await page.wrapper.get("input").trigger("keydown", { key: "Escape" });
    expect((page.wrapper.get("input").element as HTMLInputElement).value).toBe("");
    expect(page.back).not.toHaveBeenCalled();
    await page.wrapper.get("input").trigger("keydown", { key: "Escape" });
    expect(page.back).toHaveBeenCalledOnce();
    page.wrapper.unmount();
    expect(page.remember).toHaveBeenCalledWith(expect.objectContaining({ query: "", owner: null, place: "storage" }));
  });

  it("shows no switch for one group", async () => {
    const { monk } = inventoryFixture(false).characters;
    const page = view({ host: { read: async () => ({ formatVersion: 1, storage: null, characters: { monk: { ...monk!, preSearing: true } } }) } });
    await flushPromises();
    expect(page.wrapper.find(".ui-segment").exists()).toBe(false);
    expect(page.labels()).toContain("Salvage Kit");
  });

  it("falls back to the type symbol when a picture is missing", async () => {
    const fixture = inventoryFixture(false);
    const [first, ...rest] = fixture.characters.monk!.items;
    const page = view({ host: { read: async () => ({ ...fixture, characters: { monk: { ...fixture.characters.monk!, items: [{ ...first!, picture: 77, dye: [3, 0x45, 0] }, ...rest] } } }) } });
    await flushPromises();
    const picture = page.wrapper.get("[data-tile] img");
    expect(picture.attributes("src")).toBe("gw://app/item-pictures/77-69.bmp");
    await picture.trigger("error");
    expect(page.wrapper.find("[data-tile] img").exists()).toBe(false);
  });

  it("says when the file cannot be read", async () => {
    const page = view({ host: { read: async () => { throw new Error("no"); } } });
    await flushPromises();
    expect(page.wrapper.get("[role=alert]").text()).toContain("could not be read");
  });
});
