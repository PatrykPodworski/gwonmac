/**
 * The Inventory page's contract: what the game window reports, what this Mac
 * saves for each account, and how saved items become the tiles the page shows.
 *
 * The saved file holds the anonymous character key and never a name. Items are
 * saved as readable text and a picture number, so a later game update cannot
 * change what an older entry means.
 */
import { PROFESSION_BY_ID, PROFESSIONS } from "./builds/heroes.js";
import { isTravelCharacterKey, type TravelCharacterKey } from "./travel-history.js";

export const INVENTORY_FORMAT = 1;
export const INVENTORY_CHARACTER_LIMIT = 64;
/** The kernel publishes at most this many items. */
const ITEM_LIMIT = 640;
const TEXT_UNIT_LIMIT = 4_096;
const EQUIPPED_BAG = 22;
const LAST_BAG = 22;
/** Storage holds the most gold: 1,000 platinum. */
const GOLD_LIMIT = 1_000_000;

/** Guild Wars marks the items it stacks with this bit; no other item has a quantity above one. */
export const ITEM_STACKABLE = 0x8_0000;
/** Armor names a row of the client's armor table instead of a picture file. */
export const ITEM_IS_ARMOR = 0x4;

export type CharacterSex = "male" | "female";
export type ItemDye = readonly [number, number, number];

/** One item as the game window reads it. Text is still in the client's encoding. */
export type ObservedItem = Readonly<{
  bag: number; slot: number; modelFile: number; modelId: number; type: number; dye: ItemDye;
  value: number; interaction: number; quantity: number; profession: number; customized: boolean;
  name: readonly number[]; info: readonly number[];
}>;
/** The gold of the character and of the storage, as the game counts it. */
export type ObservedGold = Readonly<{ character: number; storage: number }>;
export type InventoryObservation = Readonly<{
  characterKey: TravelCharacterKey;
  sex: CharacterSex | null;
  preSearing: boolean;
  /** Null when the account's record of the character could not be read. */
  accord: boolean | null;
  gold: ObservedGold | null;
  /** The storage bags that the game had loaded. The saved items of all others stay. */
  storage: readonly number[];
  items: readonly ObservedItem[];
}>;

export const ITEM_RARITIES = ["common", "enhance", "uncommon", "rare", "unique"] as const;
export type ItemRarity = (typeof ITEM_RARITIES)[number];

/** The colours Guild Wars gives the parts of an item's details. */
export const ITEM_TONES = ["basic", "dull", "bonus", "enhance", "uncommon", "rare", "unique"] as const;
export type ItemTone = (typeof ITEM_TONES)[number];
export type ItemTextPart = readonly [tone: ItemTone, text: string];

export type SavedItem = Readonly<{
  bag: number; slot: number; modelId: number; type: number; quantity: number; stackable: boolean;
  name: string; details: readonly ItemTextPart[]; rarity: ItemRarity | null; value: number; profession: number; customized: boolean;
  dye: ItemDye;
  /** The archive file that holds the picture, or null when the game has none. */
  picture: number | null;
}>;
/** The gold is null when it could not be read. */
export type InventorySnapshot = Readonly<{ seenAt: string; gold: number | null; items: readonly SavedItem[] }>;
export type CharacterSnapshot = InventorySnapshot & Readonly<{ preSearing: boolean; accord: boolean }>;

/**
 * Characters that cannot pass items to each other through storage or trade stay
 * apart: the ones before the Searing, and the ones in Melandru's Accord.
 */
export const ITEM_GROUPS = ["world", "pre-searing", "accord", "accord-pre-searing"] as const;
export type ItemGroup = (typeof ITEM_GROUPS)[number];
export const ITEM_GROUP_NAMES: Readonly<Record<ItemGroup, string>> = Object.freeze({
  world: "World", "pre-searing": "Pre-Searing", accord: "Accord", "accord-pre-searing": "Accord Pre-Searing",
});
export const characterGroup = ({ preSearing, accord }: Pick<CharacterSnapshot, "preSearing" | "accord">): ItemGroup =>
  accord ? preSearing ? "accord-pre-searing" : "accord" : preSearing ? "pre-searing" : "world";
/** The groups that hold a character. Storage belongs to the world. */
export function savedGroups(document: InventoryDocument): readonly ItemGroup[] {
  const groups = new Set(Object.values(document.characters).map(characterGroup));
  if (document.storage) groups.add("world");
  return ITEM_GROUPS.filter((group) => groups.has(group));
}
export type InventoryDocument = Readonly<{
  formatVersion: typeof INVENTORY_FORMAT;
  storage: InventorySnapshot | null;
  characters: Readonly<Record<string, CharacterSnapshot>>;
}>;
export const EMPTY_INVENTORY: InventoryDocument = Object.freeze({
  formatVersion: INVENTORY_FORMAT, storage: null, characters: Object.freeze({}),
});

export const inventoryHasData = (document: InventoryDocument): boolean =>
  document.storage !== null || Object.keys(document.characters).length > 0;

/** Material Storage and the Xunlai panes, which every character of the account shares. */
export const isStorageBag = (bag: number): boolean => bag === 6 || (bag >= 8 && bag <= 21);

const LOCATIONS: Readonly<Record<number, string>> = Object.freeze({
  1: "Backpack", 2: "Belt Pouch", 3: "Bag 1", 4: "Bag 2", 5: "Equipment Pack", 6: "Material Storage", 7: "Unclaimed Items",
  8: "Storage 1", 9: "Storage 2", 10: "Storage 3", 11: "Storage 4", 12: "Storage 5", 13: "Storage 6", 14: "Anniversary Storage",
  15: "Storage 7", 16: "Storage 8", 17: "Storage 9", 18: "Storage 10", 19: "Storage 11", 20: "Storage 12", 21: "Storage 13",
  [EQUIPPED_BAG]: "Equipped",
});
export const bagName = (bag: number): string => LOCATIONS[bag] ?? `Bag ${bag}`;

/**
 * The client's item types in the order the page shows them. Most numbers come
 * from GWCA; a number that is missing here is shown as "Item".
 */
const ITEM_TYPES: readonly (readonly [number, string])[] = Object.freeze([
  [2, "Axe"], [5, "Bow"], [32, "Daggers"], [15, "Hammer"], [35, "Scythe"], [36, "Spear"], [27, "Sword"], [26, "Staff"], [22, "Wand"],
  [12, "Offhand"], [24, "Shield"], [16, "Headpiece"], [7, "Chest armor"], [13, "Gloves"], [19, "Leggings"], [4, "Boots"],
  [44, "Costume"], [45, "Costume headpiece"], [8, "Upgrade component"], [0, "Salvage item"], [11, "Material"], [20, "Gold"],
  [29, "Kit"], [18, "Key"], [31, "Scroll"], [9, "Usable item"], [10, "Dye"], [17, "Holiday item"], [33, "Present"], [34, "Miniature"],
  [30, "Trophy"], [21, "Quest item"], [6, "Bundle"], [43, "Book"], [3, "Bag"],
]);
const TYPE_NAMES = new Map(ITEM_TYPES);
const TYPE_ORDER = new Map(ITEM_TYPES.map(([type], index) => [type, index]));

/** The groups of the page's type filter. A type in no group counts as "other". */
const KIND_TYPES = Object.freeze({
  weapon: [2, 5, 12, 15, 22, 24, 26, 27, 32, 35, 36],
  armor: [4, 7, 13, 16, 19, 44, 45],
  upgrade: [8],
  material: [11],
  usable: [9, 10, 18, 29, 31, 33],
  miniature: [34],
  trophy: [21, 30],
} as const);
export type ItemKind = keyof typeof KIND_TYPES | "other";
const KINDS = new Map<number, ItemKind>((Object.entries(KIND_TYPES) as [ItemKind, readonly number[]][])
  .flatMap(([kind, types]) => types.map((type) => [type, kind] as const)));
/** The types of one group in page order; none for the group of all other types. */
export const kindTypes = (kind: ItemKind): readonly number[] =>
  ITEM_TYPES.map(([type]) => type).filter((type) => KINDS.get(type) === kind);
export const itemKind = (type: number): ItemKind => KINDS.get(type) ?? "other";
export const itemTypeName = (type: number): string => TYPE_NAMES.get(type) ?? "Item";

const fail = (field: string): never => { throw new TypeError(`Inventory ${field} is invalid`); };
function record(value: unknown, field: string, keys: readonly string[]): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return fail(field);
  const names = Object.keys(value);
  if (names.length !== keys.length || !keys.every((key) => Object.hasOwn(value, key))) return fail(field);
  return value as Record<string, unknown>;
}
function integer(value: unknown, maximum: number, field: string): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= maximum ? value : fail(field);
}
const flag = (value: unknown, field: string): boolean => typeof value === "boolean" ? value : fail(field);
const characterKey = (value: unknown): TravelCharacterKey => isTravelCharacterKey(value) ? value : fail("character");
function list(value: unknown, maximum: number, field: string): readonly unknown[] {
  return Array.isArray(value) && value.length <= maximum ? value : fail(field);
}
const units = (value: unknown, field: string) =>
  Object.freeze(list(value, TEXT_UNIT_LIMIT, field).map((unit) => integer(unit, 0xffff, field)));
/** The item's dye numbers, four bits each. The first byte names the model's own colours. */
export const itemDyes = ([, first, second]: ItemDye): number => first | second << 8;
function dye(value: unknown): ItemDye {
  const [tint, first, second, ...rest] = list(value, 3, "dye").map((byte) => integer(byte, 0xff, "dye"));
  if (second === undefined || rest.length !== 0) return fail("dye");
  return Object.freeze([tint!, first!, second] as const);
}
function bag(value: unknown): number {
  const number = integer(value, LAST_BAG, "bag");
  return number === 0 ? fail("bag") : number;
}

function observedGold(value: unknown): ObservedGold {
  const input = record(value, "gold", ["character", "storage"]);
  return Object.freeze({ character: integer(input.character, GOLD_LIMIT, "gold"), storage: integer(input.storage, GOLD_LIMIT, "gold") });
}

/** The game window is not trusted: main accepts only this exact shape. */
export function parseInventoryObservation(value: unknown): InventoryObservation {
  const input = record(value, "observation", ["characterKey", "sex", "preSearing", "accord", "gold", "storage", "items"]);
  const sex = input.sex === null || input.sex === "male" || input.sex === "female" ? input.sex : fail("sex");
  return Object.freeze({
    characterKey: characterKey(input.characterKey), sex, preSearing: flag(input.preSearing, "region"),
    accord: input.accord === null ? null : flag(input.accord, "mode"),
    gold: input.gold === null ? null : observedGold(input.gold), storage: Object.freeze(list(input.storage, LAST_BAG, "storage").map((number) => isStorageBag(bag(number)) ? number as number : fail("storage"))),
    items: Object.freeze(list(input.items, ITEM_LIMIT, "items").map((entry) => {
      const item = record(entry, "item", ["bag", "slot", "modelFile", "modelId", "type", "dye", "value", "interaction",
        "quantity", "profession", "customized", "name", "info"]);
      return Object.freeze({
        bag: bag(item.bag), slot: integer(item.slot, 0xff, "slot"), modelFile: integer(item.modelFile, 0xffff_ffff, "picture"),
        modelId: integer(item.modelId, 0xffff_ffff, "model"), type: integer(item.type, 0xff, "type"), dye: dye(item.dye),
        value: integer(item.value, 0xffff, "value"), interaction: integer(item.interaction, 0xffff_ffff, "flags"),
        quantity: integer(item.quantity, 0xffff, "quantity"), profession: integer(item.profession, 0xff, "profession"),
        customized: flag(item.customized, "customization"), name: units(item.name, "name"), info: units(item.info, "details"),
      });
    })),
  });
}

function text(value: unknown, maximum: number, field: string): string {
  return typeof value === "string" && value.length <= maximum ? value : fail(field);
}
function parseCharacter(value: unknown): CharacterSnapshot {
  const { preSearing, accord, ...snapshot } = record(value, "character", ["seenAt", "preSearing", "accord", "gold", "items"]);
  return Object.freeze({ ...parseSnapshot(snapshot), preSearing: flag(preSearing, "region"), accord: flag(accord, "mode") });
}
function parseSnapshot(value: unknown): InventorySnapshot {
  const input = record(value, "snapshot", ["seenAt", "gold", "items"]);
  const seenAt = text(input.seenAt, 40, "time");
  if (!Number.isFinite(Date.parse(seenAt))) return fail("time");
  return Object.freeze({
    seenAt, gold: input.gold === null ? null : integer(input.gold, GOLD_LIMIT, "gold"),
    items: Object.freeze(list(input.items, ITEM_LIMIT, "items").map((entry): SavedItem => {
      const item = record(entry, "item", ["bag", "slot", "modelId", "type", "quantity", "stackable", "name", "details", "rarity",
        "value", "profession", "customized", "dye", "picture"]);
      return Object.freeze({
        bag: bag(item.bag), slot: integer(item.slot, 0xff, "slot"), modelId: integer(item.modelId, 0xffff_ffff, "model"),
        type: integer(item.type, 0xff, "type"), quantity: integer(item.quantity, 0xffff, "quantity"),
        stackable: flag(item.stackable, "stack"), name: text(item.name, 1_024, "name"), 
        details: Object.freeze(list(item.details, 256, "details").map((part): ItemTextPart => {
          const [tone, words, ...rest] = list(part, 2, "details");
          if (rest.length !== 0) return fail("details");
          return Object.freeze([ITEM_TONES.find((known) => known === tone) ?? fail("details"), text(words, 4_096, "details")] as const);
        })),
        rarity: item.rarity === null ? null : ITEM_RARITIES.find((rarity) => rarity === item.rarity) ?? fail("rarity"),
        value: integer(item.value, 0xffff, "value"), profession: integer(item.profession, 0xff, "profession"),
        customized: flag(item.customized, "customization"), dye: dye(item.dye),
        picture: item.picture === null ? null : integer(item.picture, 0xffff_ffff, "picture"),
      });
    })),
  });
}
export function parseInventoryDocument(value: unknown): InventoryDocument {
  const input = record(value, "document", ["formatVersion", "storage", "characters"]);
  if (input.formatVersion !== INVENTORY_FORMAT) return fail("format");
  const { characters } = input;
  if (typeof characters !== "object" || characters === null || Array.isArray(characters)) return fail("characters");
  const entries = Object.entries(characters);
  if (entries.length > INVENTORY_CHARACTER_LIMIT) return fail("characters");
  return Object.freeze({
    formatVersion: INVENTORY_FORMAT,
    storage: input.storage === null ? null : parseSnapshot(input.storage),
    characters: Object.freeze(Object.fromEntries(entries.map(([key, snapshot]) => [characterKey(key), parseCharacter(snapshot)]))),
  });
}

/**
 * What the page calls each character. The game names them; until it does, a
 * character has the first digits of its key, as many as no other one shares.
 */
export function characterNames(keys: readonly string[], known: ReadonlyMap<string, string>): ReadonlyMap<string, string> {
  const unnamed = keys.filter((key) => !known.has(key));
  const digits = (key: string) => {
    let length = 4;
    while (length < key.length && unnamed.some((other) => other !== key && other.startsWith(key.slice(0, length)))) length += 1;
    return key.slice(0, length);
  };
  return new Map([...known, ...unnamed.map((key) => [key, `Character ${digits(key)}`] as const)]);
}

/** Where one part of a tile lies. A null owner is the storage every character shares. */
export type ItemPlace = Readonly<{ owner: string | null; bag: number; slot: number; quantity: number }>;
export type InventoryTile = Readonly<{
  id: string; item: SavedItem; quantity: number; group: ItemGroup; places: readonly ItemPlace[];
}>;

/**
 * One tile per item, and one tile for all stacks of a stackable item on the
 * same group. The name cannot tell two stacks apart, because Guild Wars writes it in the plural for
 * more than one; the tile takes it from the largest stack.
 */
export function inventoryTiles(document: InventoryDocument): readonly InventoryTile[] {
  const tiles = new Map<string, { item: SavedItem; group: ItemGroup; places: ItemPlace[] }>();
  const add = (owner: string | null, snapshot: InventorySnapshot, group: ItemGroup) => {
    for (const item of snapshot.items) {
      const id = item.stackable ? `stack:${group}:${item.type}:${item.modelId}:${item.picture}:${item.dye.join("-")}`
        : `${owner ?? "storage"}:${item.bag}:${item.slot}`;
      const place = Object.freeze({ owner, bag: item.bag, slot: item.slot, quantity: item.quantity });
      const tile = tiles.get(id);
      if (tile) {
        tile.places.push(place);
        if (item.quantity > tile.item.quantity) tile.item = item;
      }
      else tiles.set(id, { item, group, places: [place] });
    }
  };
  for (const [key, snapshot] of Object.entries(document.characters)) add(key, snapshot, characterGroup(snapshot));
  if (document.storage) add(null, document.storage, "world");
  const order = (type: number) => TYPE_ORDER.get(type) ?? ITEM_TYPES.length;
  return Object.freeze([...tiles].map(([id, { item, group, places }]) => Object.freeze({
    id, item, group, quantity: places.reduce((sum, place) => sum + place.quantity, 0), places: Object.freeze(places),
  })).sort((a, b) => order(a.item.type) - order(b.item.type) || a.item.type - b.item.type
    || a.item.name.localeCompare(b.item.name, "en") || a.id.localeCompare(b.id, "en")));
}

export function professionName(id: number): string | null {
  const key = PROFESSION_BY_ID.get(id);
  return key ? PROFESSIONS[key].name : null;
}

export const detailsText = (item: SavedItem): string => item.details.map(([, words]) => words).join("");

export type ItemRequirement = Readonly<{ attribute: string; level: number }>;
/** Guild Wars writes it into the details, such as "(Requires 9 Swordsmanship)"; nothing else holds it. */
export function itemRequirement(item: SavedItem): ItemRequirement | null {
  const [, level, attribute] = /\(Requires (\d+) ([^)]+)\)/u.exec(detailsText(item)) ?? [];
  return level === undefined || attribute === undefined ? null : { attribute, level: Number(level) };
}

/** Null is the choice of the items without a requirement. */
export type RequirementLevel = number | null;
/** What the requirement filter offers: only weapons have one, so every other type offers nothing. */
export function requirementChoices(
  tiles: readonly InventoryTile[],
  type: InventoryFilter["type"],
  group: ItemGroup | null,
): Readonly<{ levels: readonly RequirementLevel[]; attributes: readonly string[] }> {
  const weapons = tiles.filter(({ item, group: own }) => (group === null || own === group)
    && itemKind(item.type) === "weapon" && (type === "weapon" || type === item.type));
  const needs = weapons.map(({ item }) => itemRequirement(item));
  const levels = new Set(needs.map((need) => need?.level ?? null));
  return {
    levels: [...levels].sort((a, b) => (a ?? Infinity) - (b ?? Infinity)),
    attributes: [...new Set(needs.flatMap((need) => need ? [need.attribute] : []))].sort((a, b) => a.localeCompare(b, "en")),
  };
}

export type InventoryPlaceFilter = "carried" | "equipped" | "storage";
export type InventoryFilter = Readonly<{
  query: string;
  /** Null shows every character and the storage. */
  owner: string | null;
  place: InventoryPlaceFilter | null;
  /** A group of types, or one type by its number. */
  type: ItemKind | number | null;
  /** Any of these; an empty list shows all. */
  rarities: readonly ItemRarity[];
  /** Any of these levels; an empty list shows all. */
  requirements: readonly RequirementLevel[];
  /** The attribute an item must require; null shows all. */
  attribute: string | null;
  /** Null shows every group. */
  group: ItemGroup | null;
}>;
const placeKind = (bagNumber: number): InventoryPlaceFilter =>
  isStorageBag(bagNumber) ? "storage" : bagNumber === EQUIPPED_BAG ? "equipped" : "carried";

const fold = (value: string) => value.toLowerCase().replace(/[’‘ʼ]/gu, "'").trim();

/**
 * Keeps the places that pass the filter and drops the tiles without one, so a
 * stack's total counts only what the filter shows. Every word of the search
 * must be in the item's name, type, profession, details or place.
 */
export function filterInventory(
  tiles: readonly InventoryTile[],
  filter: InventoryFilter,
  ownerName: (owner: string | null) => string,
): readonly InventoryTile[] {
  const words = fold(filter.query).split(/\s+/u).filter(Boolean);
  return tiles.flatMap((tile) => {
    const { type, rarity } = tile.item;
    if (filter.group !== null && tile.group !== filter.group) return [];
    if (filter.type !== null && filter.type !== (typeof filter.type === "number" ? type : itemKind(type))) return [];
    if (filter.rarities.length > 0 && (rarity === null || !filter.rarities.includes(rarity))) return [];
    if (filter.requirements.length > 0 || filter.attribute !== null) {
      const need = itemRequirement(tile.item);
      if (filter.requirements.length > 0 && !filter.requirements.includes(need?.level ?? null)) return [];
      if (filter.attribute !== null && need?.attribute !== filter.attribute) return [];
    }
    const places = tile.places.filter((place) => (filter.owner === null || place.owner === filter.owner)
      && (filter.place === null || placeKind(place.bag) === filter.place));
    if (places.length === 0) return [];
    if (words.length > 0) {
      const { item } = tile;
      const haystack = fold([item.name, itemTypeName(item.type), professionName(item.profession) ?? "", detailsText(item),
        ...places.flatMap((place) => [ownerName(place.owner), bagName(place.bag)])].join("\n"));
      if (!words.every((word) => haystack.includes(word))) return [];
    }
    return places.length === tile.places.length ? [tile] : [Object.freeze({
      ...tile, places: Object.freeze(places), quantity: places.reduce((sum, place) => sum + place.quantity, 0),
    })];
  });
}

export type InventoryGold = Readonly<{ owner: string | null; amount: number }>;
/** The known gold in the chosen places: characters first, then the storage they share. */
export function inventoryGold(
  document: InventoryDocument,
  filter: Pick<InventoryFilter, "owner" | "place" | "group">,
): readonly InventoryGold[] {
  const { owner, place, group } = filter;
  const characters = place === null || place === "carried" ? Object.entries(document.characters)
    .filter(([key, snapshot]) => (owner === null || key === owner) && (group === null || characterGroup(snapshot) === group)) : [];
  const storage = (place === null || place === "storage") && owner === null && (group === null || group === "world") ? document.storage : null;
  return [...characters, ...(storage ? [[null, storage] as const] : [])]
    .flatMap(([key, { gold }]) => gold === null ? [] : [{ owner: key, amount: gold }]);
}
export const goldTotal = (gold: readonly InventoryGold[]): number => gold.reduce((sum, { amount }) => sum + amount, 0);

/** A full account is larger than the clipboard ceiling that game text has. */
const INVENTORY_COPY_LIMIT = 4 * 1024 * 1024;
export function parseInventoryCopy(value: unknown): string {
  const copied = text(value, INVENTORY_COPY_LIMIT, "copy");
  return copied.length === 0 ? fail("copy") : copied;
}

/**
 * The text the page copies: plain English keys and no internal numbers, for an
 * agent to read. One line per item keeps it short and still readable.
 */
export function inventoryJson(
  tiles: readonly InventoryTile[],
  gold: readonly InventoryGold[],
  document: InventoryDocument,
  ownerName: (owner: string | null) => string,
): string {
  const owners = new Set(tiles.flatMap((tile) => tile.places.map((place) => place.owner)));
  for (const { owner } of gold) owners.add(owner);
  const seenAt = (owner: string | null) => (owner === null ? document.storage : document.characters[owner])?.seenAt ?? null;
  const savedAt = JSON.stringify(Object.fromEntries([...owners].map((owner) => [ownerName(owner), seenAt(owner)])));
  const money = JSON.stringify({ total: goldTotal(gold), places: Object.fromEntries(gold.map(({ owner, amount }) => [ownerName(owner), amount])) });
  const lines = tiles.map(({ item, quantity, group, places }) => JSON.stringify({
    name: item.name, quantity, type: itemTypeName(item.type), rarity: item.rarity === "enhance" ? "magical" : item.rarity, details: detailsText(item) || null,
    requirement: itemRequirement(item) ?? undefined,
    profession: professionName(item.profession), valueEach: item.value, customized: item.customized,
    ...(group === "world" ? {} : { group: ITEM_GROUP_NAMES[group] }),
    places: places.map((place) => ({ owner: ownerName(place.owner), location: bagName(place.bag), slot: place.slot + 1, quantity: place.quantity })),
  }));
  return `{"savedAt":${savedAt},"gold":${money},"items":[\n${lines.join(",\n")}\n]}`;
}
