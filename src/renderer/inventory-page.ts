/**
 * The Hub's Inventory row and page. The page itself is part of the lazy Tools
 * bundle; this module loads it and connects it to the saved items, the
 * character names of this session and the setting that turns saving on.
 */
import type { HubDestination, HubPresenter, HubRow, HubSource, HubViewMount } from "../shared/hub.js";
import { matchHubRows, normaliseHubQuery, parseHubQuery } from "../shared/hub.js";
import type { InventorySaving, InventoryViewHost, InventoryViewResume } from "../shared/inventory-view.js";
import {
  ITEM_GROUPS, ITEM_GROUP_NAMES, bagName, characterNames, filterInventory, inventoryHasData, inventoryTiles, itemDyes, itemTypeName,
  type InventoryTile, type ItemGroup,
} from "../shared/inventory.js";
import { ITEM_PICTURE_ROUTE } from "../shared/contracts.js";
import { TOOL_PRESENTATION } from "../shared/tool-presentation.js";
import type { EmbeddedToolsBundle } from "../shared/tools-bundle-contracts.js";
import type { ToolsGwNativeApi } from "../shared/contracts.js";
import { requireToolsApi } from "./tools-native-api.js";
import { ensureToolsStylesheet } from "./tools-stylesheet.js";

type Mount = EmbeddedToolsBundle<HTMLElement>["mountInventory"];

const ROW_DETAIL: Readonly<Record<InventorySaving, string>> = Object.freeze({
  on: "Items of all your characters and your storage", off: "Saved items · saving is off",
  failing: "Saved items · new items cannot be saved now", unavailable: "Saved items · saving does not work in this Guild Wars version",
});
/** The Hub shows the best few items; the rest are one row away, on the page. */
const ITEMS_SHOWN = 8;

/** Who plays now, by character key. The key is null during a map load and at the character selection. */
type InventoryPlayer = Readonly<{ key(): string | null; subscribe(listener: () => void): () => void }>;

export function createInventoryPage(input: Readonly<{
  hub: HubPresenter<HTMLElement> & { direct(destination: HubDestination, open: () => void): void };
  native: Pick<ToolsGwNativeApi, "inventory" | "hubSettings">;
  load(): Promise<Mount>;
  /** Whether new items reach the saved file while the setting is on. */
  recording(): Exclude<InventorySaving, "off">;
  /** The player deletes the saved items of one character, or all: a reading from before must not bring them back. */
  onForget?(characterKey?: string): void;
  /** Missing where no companion can tell who plays. */
  player?: InventoryPlayer;
}>) {
  const { hub, native } = input;
  const listeners = new Set<() => void>();
  const refresh = () => { for (const listener of [...listeners]) listener(); };
  const toolsOn = () => !!window.gwToolsSettings?.().gwonmacTools;
  const saving = (): InventorySaving =>
    toolsOn() && !!window.gwToolsSettings?.().inventoryEnabled ? input.recording() : "off";
  /** The saved items, for the Hub's search. They keep the page reachable after the player turns saving off. */
  let tiles: readonly InventoryTile[] = [];
  let keys: readonly string[] = [];
  let hasData = false;
  let reading = 0;
  let mount: Mount | null = null;
  let disposed = false;
  let character = input.player?.key() ?? null;
  let picked: ItemGroup | null = null;
  const stopPlayer = input.player?.subscribe(() => {
    const next = input.player?.key() ?? null;
    if (next === null || next === character) return;
    character = next;
    picked = null;
    refresh();
  });

  const checkData = (): Promise<void> => {
    const request = ++reading;
    return native.inventory.get().then((document) => {
      if (disposed || request !== reading) return;
      tiles = inventoryTiles(document);
      keys = Object.keys(document.characters);
      hasData = inventoryHasData(document);
      refresh();
    }, () => { /* The page itself reports a file that cannot be read. */ });
  };

  function confirm(ask: Readonly<{ title: string; question: string; consequence: string; label: string; receipt: string; run(): Promise<void> }>) {
    hub.showView(ask.title, (target, back, footer) => {
      const page = target.ownerDocument.createElement("section");
      page.className = "hub-detail hub-confirm";
      page.tabIndex = 0;
      const question = target.ownerDocument.createElement("h2");
      question.textContent = ask.question;
      page.setAttribute("aria-label", ask.question);
      const consequence = target.ownerDocument.createElement("p");
      consequence.textContent = ask.consequence;
      page.append(question, consequence);
      target.append(page);
      footer.primary({ label: ask.label, destructive: true, armed: true, run: async (task) => {
        await ask.run();
        await checkData();
        if (task.live()) { back(); hub.notify(ask.receipt); } else task.done(ask.receipt);
      } });
      footer.secondary({ label: "Keep", run: back });
      return () => page.remove();
    });
  }
  const confirmClear = () => confirm({
    title: "Delete saved items?", question: "Delete the saved items of this account?",
    consequence: `The list of every character and the storage goes from this Mac. Your items in Guild Wars stay.${
      saving() === "on" ? " Saving stays on, so each character comes back when its items change or when you log in with it again." : ""}`,
    label: "Delete saved items", receipt: "Deleted the saved items.",
    async run() {
      input.onForget?.();
      await native.inventory.clear();
    },
  });
  const confirmRemove = (characterKey: string, name: string) => confirm({
    title: "Remove this character?", question: `Remove ${name} from Inventory?`,
    consequence: `The saved items and gold of ${name} go from this Mac. The saved storage, your other characters and your items in Guild Wars stay.${
      saving() === "on" ? " Saving stays on, so the character comes back when its items change or when you log in with it again." : ""}`,
    label: "Remove character", receipt: `Removed ${name}.`,
    async run() {
      input.onForget?.(characterKey);
      await native.inventory.remove(characterKey);
    },
  });

  const names = () => {
    const list = window.gwCharacterList?.state;
    return new Map(list?.status === "ready" ? list.characters.map(({ characterKey, name }) => [characterKey, name]) : []);
  };
  const host: InventoryViewHost = {
    read: () => native.inventory.get(),
    saving,
    turnOn: () => native.hubSettings.update({ kind: "tool", tool: "inventory", enabled: true }),
    rarityBorders: () => window.gwToolsSettings?.().inventoryRarityBorders ?? true,
    askClear: confirmClear,
    askRemove: confirmRemove,
    characterNames: names,
    currentCharacter: () => character,
    pickedGroup: () => picked,
    pickGroup(group) { picked = group; },
    copy: (text) => native.inventory.copy(text),
    subscribe(listener) {
      listeners.add(listener);
      const stopNames = window.gwCharacterList?.subscribe(listener);
      return () => { listeners.delete(listener); stopNames?.(); };
    },
  };

  function page(start?: InventoryViewResume): HubViewMount<HTMLElement> {
    let resume = start;
    let resumeCharacter = character;
    return (target, back, footer) => {
      if (resume && resumeCharacter !== character) resume = { ...resume, group: null };
      let active = true;
      let unmount = () => {};
      const show = (loaded: Mount) => {
        unmount = loaded(target, { host, back, footer, ...(resume ? { resume } : {}), ...(resume && resume === start ? { reveal: true } : {}), onRemember: (state) => { resume = state; resumeCharacter = character; } }).dispose;
      };
      if (mount) show(mount);
      else {
        const message = target.ownerDocument.createElement("p");
        message.className = "hub-empty";
        message.setAttribute("role", "status");
        const retry = target.ownerDocument.createElement("button");
        retry.type = "button";
        retry.className = "ui-button";
        retry.textContent = "Try again";
        target.append(message, retry);
        const attempt = () => {
          message.textContent = "Loading Inventory…";
          retry.hidden = true;
          input.load().then((loaded) => {
            mount = loaded;
            if (!active) return;
            message.remove();
            retry.remove();
            show(loaded);
          }).catch(() => {
            if (!active) return;
            message.textContent = "Inventory could not load. Your saved items are unchanged.";
            retry.hidden = false;
            retry.focus();
          });
        };
        retry.onclick = attempt;
        attempt();
        unmount = () => { message.remove(); retry.remove(); };
      }
      return () => { active = false; unmount(); };
    };
  }
  const reachable = () => !disposed && toolsOn() && (saving() !== "off" || hasData);
  const show = (start?: InventoryViewResume) => hub.showView(TOOL_PRESENTATION.inventory.label, page(start), reachable, "inventory");
  const open = () => show();
  const row = (): HubRow => ({
    id: "inventory", title: TOOL_PRESENTATION.inventory.label,
    detail: ROW_DETAIL[saving()],
    group: "Tools", keywords: "items bags storage xunlai equipment materials export json", action: "Show inventory",
    navigate: open, run: open,
  });
  /** Matches as the page does, over every group; an item whose name matches comes first. */
  function itemRows(query: string): readonly HubRow[] {
    const { term, text } = parseHubQuery(query);
    const openRow = { ...row(), title: "Open Inventory" };
    if (!term) return [openRow];
    const known = characterNames(keys, names());
    const ownerName = (key: string | null) => key === null ? "Storage" : known.get(key) ?? "Character";
    const words = term.split(" ");
    const rank = (tile: InventoryTile) => ITEM_GROUPS.indexOf(tile.group)
      + (words.every((word) => normaliseHubQuery(tile.item.name).includes(word)) ? 0 : ITEM_GROUPS.length);
    const found = [...filterInventory(tiles, { query: text, owner: null, place: null, type: null, rarities: [], requirements: [], attribute: null, group: null }, ownerName)]
      .sort((a, b) => rank(a) - rank(b));
    const start = (tile: InventoryTile): InventoryViewResume =>
      ({ query: text, owner: null, place: null, type: null, rarities: [], requirements: [], attribute: null, group: tile.group, selected: tile.id, scroll: 0 });
    const rows = found.slice(0, ITEMS_SHOWN).map((tile): HubRow => {
      const { item, group, quantity, places } = tile;
      const holders = [...new Set(places.map(({ owner, bag }) => owner === null ? bagName(bag) : ownerName(owner)))];
      const go = () => show(start(tile));
      return {
        id: `item:${tile.id}`, title: quantity > 1 ? `${item.name} × ${quantity.toLocaleString("en-US")}` : item.name,
        detail: [...(group === "world" ? [] : [ITEM_GROUP_NAMES[group]]), itemTypeName(item.type), holders.join(", ")].join(" · "),
        group: "Items", action: "Show in Inventory", navigate: go, run: go,
        ...(item.picture === null ? {} : { icon: `gw://app/${ITEM_PICTURE_ROUTE(item.picture, itemDyes(item.dye))}` }),
      };
    });
    if (found.length <= ITEMS_SHOWN) return rows;
    const all = () => show(start(found[0]!));
    return [...rows, { id: "items:more", title: `All ${found.length} items`, detail: "Open Inventory with this search", group: "Items", action: "Show in Inventory", navigate: all, run: all }];
  }
  const source: HubSource = {
    lookup: (id) => id === "inventory" && reachable() ? row() : undefined,
    search: (query) => !reachable() ? [] : parseHubQuery(query).scope === "item" ? itemRows(query) : matchHubRows([row()], query),
    setVisible(visible) { if (visible && toolsOn()) void checkData(); },
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
  const onCommand = (event: Event) => {
    if (!reachable()) return;
    event.preventDefault();
    hub.direct("inventory", open);
  };
  const detach = hub.attach(source);
  window.addEventListener("gw:inventory-open", onCommand);
  window.addEventListener("gw:tools-settings", refresh);
  return Object.freeze({
    /** New items are on disk: an open page reads them. */
    recorded() { void checkData(); },
    dispose() {
      disposed = true;
      stopPlayer?.();
      window.removeEventListener("gw:tools-settings", refresh);
      window.removeEventListener("gw:inventory-open", onCommand);
      detach();
      listeners.clear();
    },
  });
}

type InventoryPage = ReturnType<typeof createInventoryPage>;
let mounted: InventoryPage | null = null;
/**
 * Connects the page to the Hub of this game window, once: the companion mounts
 * it, and so do the Tools that run without one. Null without a Hub, or when the
 * page is there already.
 */
export function mountInventoryPage(recording: () => Exclude<InventorySaving, "off">, onForget: (characterKey?: string) => void = () => {}, player?: InventoryPlayer): InventoryPage | null {
  const hub = window.gwHub;
  if (!hub || mounted) return null;
  const page = createInventoryPage({ hub, native: requireToolsApi(), recording, onForget, ...(player ? { player } : {}), load: async () => {
    ensureToolsStylesheet(document);
    const specifier = "./tools/tools-app.js";
    return (await import(specifier) as EmbeddedToolsBundle<HTMLElement>).mountInventory;
  } });
  mounted = Object.freeze({ ...page, dispose() { mounted = null; page.dispose(); } });
  return mounted;
}
