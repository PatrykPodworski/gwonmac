/**
 * Type-only boundary between the Inventory page's loader and its Vue view.
 *
 * The host owns the saved file, the setting and the character names. The view
 * asks for them here and holds no bridge of its own.
 */
import type { InventoryDocument, InventoryPlaceFilter, ItemGroup, ItemKind, ItemRarity, RequirementLevel } from "./inventory.js";
import type { HubViewFooter } from "./hub.js";

/**
 * Whether new items are saved: yes, not by the player's choice, not because
 * they cannot be read or written now, or not in this version of Guild Wars.
 */
export type InventorySaving = "on" | "off" | "failing" | "unavailable";

export type InventoryViewHost = Readonly<{
  read(): Promise<InventoryDocument>;
  saving(): InventorySaving;
  turnOn(): Promise<void>;
  /** Whether the line around an item has the colour of its rarity. */
  rarityBorders(): boolean;
  /** Opens the page that asks before it deletes the saved items. */
  askClear(): void;
  /** Opens the page that asks before it removes one character, by the name the page shows. */
  askRemove(characterKey: string, name: string): void;
  /** The names this game session knows, by character key. The saved file has none. */
  characterNames(): ReadonlyMap<string, string>;
  /** The key of the character that plays, or of the last one that did. Null until one is known. */
  currentCharacter(): string | null;
  /** The world the player picked by hand. It lasts until the character changes. */
  pickedGroup(): ItemGroup | null;
  pickGroup(group: ItemGroup): void;
  copy(text: string): Promise<void>;
  /** Called after a save, a change of the setting or the character, and when names arrive. */
  subscribe(listener: () => void): () => void;
}>;
export type InventoryViewResume = Readonly<{
  query: string; owner: string | null; place: InventoryPlaceFilter | null;
  type: ItemKind | number | null; rarities: readonly ItemRarity[];
  requirements: readonly RequirementLevel[]; attribute: string | null;
  /** The world of the item that a search opened. Null follows the player's pick, then the character. */
  group: ItemGroup | null; selected: string | null; scroll: number;
}>;
export type InventoryViewOptions = Readonly<{
  host: InventoryViewHost;
  back(): void;
  footer: HubViewFooter;
  resume?: InventoryViewResume;
  /** Shows the selected item's details at once: the player chose it in a search. */
  reveal?: boolean;
  onRemember(state: InventoryViewResume): void;
}>;
