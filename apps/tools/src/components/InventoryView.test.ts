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
    read: async () => inventoryFixture(input.empty ?? false), saving: () => input.saving ?? "on", turnOn: vi.fn(async () => {}), rarityBorders: () => true, askClear: vi.fn(), askRemove: vi.fn(),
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

/** Gives the page a size, as the Hub window does. */
function sizedView(size: Readonly<{ width: number; height: number }>) {
  let report: (size: Readonly<{ width: number; height: number }>) => void = () => {};
  vi.stubGlobal("ResizeObserver", class {
    constructor(changed: (entries: readonly { contentRect: typeof size }[]) => void) { report = (contentRect) => changed([{ contentRect }]); }
    observe() { report(size); }
    disconnect() {}
  });
  const page = view();
  const button = () => page.wrapper.get<HTMLButtonElement>(".inventory-filters-button");
  return { ...page, button, open: () => button().attributes("aria-expanded"),
    resize: async (next: typeof size) => { report(next); await flushPromises(); } };
}
const NORMAL = { width: 700, height: 420 };
const SMALLEST = { width: 304, height: 260 };

afterEach(() => { document.body.replaceChildren(); window.localStorage.clear(); vi.unstubAllGlobals(); });

describe("InventoryView", () => {
  it("folds the filters with one button and remembers it for the next visit", async () => {
    const page = sizedView(NORMAL);
    await flushPromises();
    expect(page.open()).toBe("true");
    await page.wrapper.get("input").setValue("iron");
    await page.wrapper.get("input").trigger("keydown", { key: "ArrowDown" });
    expect(page.open()).toBe("true");
    await page.button().trigger("click");
    expect(page.open()).toBe("false");
    page.wrapper.unmount();

    const next = sizedView(NORMAL);
    await flushPromises();
    expect(next.open()).toBe("false");
    await next.button().trigger("click");
    expect(next.open()).toBe("true");
  });

  it("counts each kind of filter in use on the button", async () => {
    const page = sizedView(NORMAL);
    await flushPromises();
    expect(page.button().text()).toBe("Filters");
    await page.wrapper.findAll("select")[2]!.setValue("weapon");
    for (const name of ["Rare", "Unique"]) await page.wrapper.findAll(".inventory-rarities button").find((button) => button.text() === name)!.trigger("click");
    expect(page.button().text()).toBe("Filters2 active");
    await page.wrapper.findAll("button").find((button) => button.text() === "Reset filters")!.trigger("click");
    expect(page.button().text()).toBe("Filters");
  });

  it("keeps the filters of a small page closed until asked, and closes them on the way to the items", async () => {
    const page = sizedView(SMALLEST);
    await flushPromises();
    const input = page.wrapper.get("input");
    const reopen = async () => { await page.button().trigger("click"); expect(page.open()).toBe("true"); };
    expect(page.open()).toBe("false");

    await reopen();
    await page.wrapper.findAll("select")[0]!.trigger("keydown", { key: "Escape" });
    expect(page.open()).toBe("false");
    expect(document.activeElement).toBe(page.button().element);
    expect(page.back).not.toHaveBeenCalled();
    await page.button().trigger("keydown", { key: "Escape" });
    expect(page.back).toHaveBeenCalledTimes(1);

    await reopen();
    await input.setValue("iron");
    expect(page.open()).toBe("false");
    await reopen();
    await input.trigger("keydown", { key: "ArrowDown" });
    expect(page.open()).toBe("false");
    await reopen();
    await page.wrapper.get(".inventory-grid").trigger("focus");
    expect(page.open()).toBe("false");
  });

  it("keeps the fold of the normal size apart from the panel of a small page", async () => {
    const page = sizedView(NORMAL);
    await flushPromises();
    await page.resize(SMALLEST);
    expect(page.open()).toBe("false");
    await page.button().trigger("click");
    await page.resize(NORMAL);
    expect(page.open()).toBe("true");
    await page.resize(SMALLEST);
    expect(page.open()).toBe("false");
  });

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

  describe("requirement filter", () => {
    const LONG = "A Shield Whose Very Long Name Does Not Fit On One Line";
    async function open(input: Parameters<typeof view>[0] = {}) {
      const page = view(input);
      await flushPromises();
      const select = (name: string) => page.wrapper.findAll("label").find((label) => label.find("span").exists() && label.get("span").text() === name)?.get("select");
      const values = () => page.wrapper.findAll(".inventory-requirements button");
      return { ...page, values: () => values().map((button) => button.text()), attribute: () => select("Attribute"),
        pressed: () => values().filter((button) => button.attributes("aria-pressed") === "true").map((button) => button.text()),
        type: (value: string) => select("Type")!.setValue(value),
        press: (name: string) => values().find((button) => button.text() === name)!.trigger("click") };
    }

    it("shows the shields that need the chosen value and attribute", async () => {
      const page = await open();
      await page.type("24");
      expect(page.values()).toEqual(["9", "12", "None"]);
      expect(page.attribute()!.findAll("option").map((option) => option.text())).toEqual(["All attributes", "Strength", "Tactics"]);
      await page.press("9");
      expect(page.labels()).toEqual(["Strength Shield 9", "Tactics Shield 9"]);
      await page.attribute()!.setValue("Tactics");
      expect(page.labels()).toEqual(["Tactics Shield 9"]);
      await page.press("12");
      expect(page.labels()).toEqual(["Tactics Shield 12", "Tactics Shield 9"]);
      await page.attribute()!.setValue("");
      await page.press("9");
      await page.press("12");
      await page.press("None");
      expect(page.labels()).toEqual([LONG]);
    });

    it("offers what the chosen type has, whatever the other filters are", async () => {
      const page = await open();
      expect(page.values()).toEqual([]);
      await page.type("27");
      expect([page.values(), page.attribute()]).toEqual([["9"], undefined]);
      await page.type("weapon");
      await page.wrapper.get("input").setValue("no such item");
      await page.wrapper.get(".inventory-rarities [data-rarity=unique]").trigger("click");
      expect(page.values()).toEqual(["9", "12", "None"]);
      expect(page.attribute()!.findAll("option")).toHaveLength(6);
      await page.type("armor");
      expect([page.values(), page.attribute()]).toEqual([[], undefined]);
    });

    it("clears with every change of the type and with the reset", async () => {
      const page = await open();
      const choose = async () => {
        await page.type("24");
        await page.press("9");
        await page.attribute()!.setValue("Tactics");
      };
      await choose();
      await page.type("weapon");
      expect(page.pressed()).toEqual([]);
      expect((page.attribute()!.element as HTMLSelectElement).value).toBe("");
      expect(page.labels()).toContain("Chaos Axe");
      await choose();
      await page.type("armor");
      expect(page.labels()).toEqual(["Woven Vestments"]);
      await choose();
      await page.wrapper.findAll("button").find((button) => button.text() === "Reset filters")!.trigger("click");
      await page.type("24");
      expect(page.pressed()).toEqual([]);
      expect(page.labels()).toHaveLength(4);
    });

    it("ignores a value and an attribute that the group of characters does not offer", async () => {
      const page = await open();
      await page.type("weapon");
      await page.press("12");
      await page.attribute()!.setValue("Tactics");
      expect(page.labels()).toEqual(["Tactics Shield 12"]);
      await page.wrapper.findAll(".ui-segment button")[2]!.trigger("click");
      expect(page.values()).toEqual(["None"]);
      expect(page.labels()).toEqual(["Fiery Dragon Sword"]);
    });

    it("comes back with the page", async () => {
      const page = await open({ resume: { query: "", owner: null, place: null, type: 24, rarities: [], requirements: [9], attribute: "Tactics", group: "world", selected: null, scroll: 0 } });
      expect(page.labels()).toEqual(["Tactics Shield 9"]);
      page.wrapper.unmount();
      expect(page.remember).toHaveBeenCalledWith(expect.objectContaining({ type: 24, requirements: [9], attribute: "Tactics" }));
    });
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
    // Only the world has a storage.
    await place!.setValue("storage");
    character = "accord";
    page.notify();
    await flushPromises();
    expect([world(page), ...values()]).toEqual(["Accord", "", ""]);
    expect(page.labels()).toEqual(["Fiery Dragon Sword", "Iron Ingots, 40"]);
  });

  it("applies a requirement only in the worlds that offer it, through a switch and a removal of the current character", async () => {
    let document = inventoryFixture(false);
    let character = "monk";
    const page = view({ host: { read: async () => document, currentCharacter: () => character } });
    await flushPromises();
    const select = (name: string) => page.wrapper.findAll("label").find((label) => label.find("span").exists() && label.get("span").text() === name)!.get("select");
    const pressed = () => page.wrapper.findAll(".inventory-requirements [aria-pressed=true]").map((button) => button.text());
    await select("Type").setValue("weapon");
    await page.wrapper.findAll(".inventory-requirements button").find((button) => button.text() === "12")!.trigger("click");
    await select("Attribute").setValue("Tactics");
    expect(page.labels()).toEqual(["Tactics Shield 12"]);
    character = "accord";
    page.notify();
    await flushPromises();
    expect([world(page), pressed(), page.labels()]).toEqual(["Accord", [], ["Fiery Dragon Sword"]]);
    await select("Character").setValue("accord");
    await page.run("Remove this character…");
    expect(page.host.askRemove).toHaveBeenCalledWith("accord", expect.any(String));
    document = { ...document, characters: Object.fromEntries(Object.entries(document.characters).filter(([key]) => key !== "accord")) };
    page.notify();
    await flushPromises();
    expect([world(page), (select("Character").element as HTMLSelectElement).value, pressed(), page.labels()]).toEqual(["World", "", ["12"], ["Tactics Shield 12"]]);
    expect(page.actions.map(({ label }) => label)).not.toContain("Remove this character…");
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

    const found = view({ host, resume: { query: "iron", owner: null, place: null, type: null, rarities: [], requirements: [], attribute: null, group: "world", selected: null, scroll: 0 } });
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
    expect(all!.items).toHaveLength(75);
  });

  it("offers to remove the chosen character only", async () => {
    let document = inventoryFixture(false);
    const page = view({ host: { read: async () => document } });
    await flushPromises();
    const labels = () => page.actions.map(({ label }) => label);
    expect(labels()).toEqual(["Copy all as JSON", "Delete saved items…"]);
    const [owner, place] = page.wrapper.findAll("select");
    await owner!.setValue("warrior");
    expect(labels()).toEqual(["Copy 6 shown as JSON", "Copy all as JSON", "Remove this character…", "Delete saved items…"]);
    // The list of the shared storage belongs to no character.
    await place!.setValue("storage");
    expect(labels()).not.toContain("Remove this character…");
    await place!.setValue("");
    await owner!.setValue("monk");
    await page.run("Remove this character…");
    expect(page.host.askRemove).toHaveBeenCalledExactlyOnceWith("monk", "Test Monk");
    expect(page.host.askClear).not.toHaveBeenCalled();
    document = { ...document, characters: { warrior: document.characters.warrior! } };
    page.notify();
    await flushPromises();
    expect((owner!.element as HTMLSelectElement).value).toBe("");
    expect(page.labels()).toContain("Chaos Axe");
    expect(labels()).toEqual(["Copy all as JSON", "Delete saved items…"]);
  });

  it("shows all characters when the remembered one was removed", async () => {
    const page = view({ resume: { query: "", owner: "removed", place: null, type: null, rarities: [], requirements: [], attribute: null, group: "world", selected: null, scroll: 0 } });
    await flushPromises();
    expect((page.wrapper.findAll("select")[0]!.element as HTMLSelectElement).value).toBe("");
    expect(page.labels()).toContain("Chaos Axe");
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
    const page = view({ resume: { query: "bones", owner: null, place: "storage", type: null, rarities: [], requirements: [], attribute: null, group: "world", selected: null, scroll: 0 } });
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
