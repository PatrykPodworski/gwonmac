<script setup lang="ts">
/**
 * The Hub's Inventory page: the saved items of every character and the shared
 * storage in one packed grid, with the game's own pictures and a tooltip.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { HUB_SEARCH_GLYPH } from "../../../../src/shared/ui/hub-search";
import { listIndexAfter, listKeyStep, listPage } from "../../../../src/shared/ui/list-keys";
import { isHubBackKey } from "../../../../src/shared/keyboard-shortcuts";
import { ITEM_PICTURE_ROUTE } from "../../../../src/shared/contracts";
import {
  ITEM_GROUP_NAMES, bagName, characterGroup, characterNames, filterInventory, goldTotal, inventoryGold, inventoryHasData, inventoryJson, inventoryTiles, itemDyes, itemTypeName, kindTypes, professionName, requirementChoices, savedGroups,
  type InventoryDocument, type InventoryPlaceFilter, type InventoryTile, type ItemGroup, type ItemKind, type ItemRarity, type RequirementLevel,
} from "../../../../src/shared/inventory";
import type { InventorySaving, InventoryViewOptions } from "../../../../src/shared/inventory-view";
import MoneyAmount from "./MoneyAmount.vue";
import { slideToNewPlace } from "../slide-to-new-place";
import { loadFiltersFolded, saveFiltersFolded } from "../inventory-filters-fold";

const props = defineProps<{ options: InventoryViewOptions }>();
const { host, resume } = props.options;

const PLACES: readonly (readonly [InventoryPlaceFilter | "", string])[] = [
  ["", "Everywhere"], ["carried", "Bags"], ["equipped", "Equipped"], ["storage", "Storage"],
];
/** Each group of types, what the list calls all of it, and the types it holds. */
const TYPE_GROUPS = ([
  ["weapon", "Weapons"], ["armor", "Armor"], ["upgrade", "Upgrades"], ["material", "Materials"],
  ["usable", "Usable items"], ["miniature", "Miniatures"], ["trophy", "Trophies"], ["other", "Other"],
] as const).map(([id, label]) => ({ id, label, types: kindTypes(id).map((type) => ({ type, label: itemTypeName(type) })) }));
/** The Guild Wars Wiki's rarity names; the client itself calls the blue one "Enhance". */
const RARITIES: readonly (readonly [ItemRarity, string])[] = [
  ["common", "Common"], ["enhance", "Magical"], ["uncommon", "Uncommon"], ["rare", "Rare"], ["unique", "Unique"],
];
const STORAGE = "Storage";
const NOT_SAVING: Readonly<Record<Exclude<InventorySaving, "on">, string>> = {
  off: "Saving is off. These items stay as they were.",
  failing: "New items cannot be saved now. This list can be out of date.",
  unavailable: "Your items cannot be read in this version of Guild Wars yet. Items that were saved before stay here.",
};

const root = ref<HTMLElement | null>(null);
const grid = ref<HTMLElement | null>(null);
const input = ref<HTMLInputElement | null>(null);
const tooltip = ref<HTMLElement | null>(null);
const saved = shallowRef<InventoryDocument | null>(null);
const failed = ref(false);
const saving = ref(host.saving());
const rarityBorders = ref(host.rarityBorders());
const known = shallowRef(host.characterNames());
const names = computed(() => characterNames(Object.keys(saved.value?.characters ?? {}), known.value));
const query = ref(resume?.query ?? "");
const owner = ref(resume?.owner ?? "");
const place = ref<InventoryPlaceFilter | "">(resume?.place ?? "");
const type = ref<ItemKind | number | "">(resume?.type ?? "");
const rarities = ref<readonly ItemRarity[]>(resume?.rarities ?? []);
const chosenRequirements = ref<readonly RequirementLevel[]>(resume?.requirements ?? []);
const chosenAttribute = ref(resume?.attribute ?? "");
const character = ref(host.currentCharacter());
const pickedGroup = ref(host.pickedGroup());
/** The world of an item from a search goes before the player's pick, on this page only. */
const openedGroup = ref<ItemGroup | null>(resume?.group ?? null);
const selected = ref<string | null>(resume?.selected ?? null);
const hovered = ref<string | null>(null);
/** The selected tile shows its line and tooltip only while the keyboard moves the selection: the pointer has no use for it. */
const keyboard = ref(false);
const feedback = ref("");
/** Pictures that failed since the last reading, by address: another dye can still load. */
const missing = ref(new Set<string>());
const now = ref(Date.now());

/** Below this the open filters leave no full row of items. */
const isSmall = (width: number, height: number) => width < 440 || height < 330;
const small = ref(false);
const folded = ref(loadFiltersFolded());
/** On a small page the filters are a panel over the items; it never stays open between visits. */
const panelOpen = ref(false);
const filtersOpen = computed(() => small.value ? panelOpen.value : !folded.value);
/** The filters move for a click, not when a resize changes the layout. */
const animated = ref(false);
const results = ref<HTMLElement | null>(null);
const filtersButton = ref<HTMLButtonElement | null>(null);
const sizes = new ResizeObserver(([entry]) => { if (entry) small.value = isSmall(entry.contentRect.width, entry.contentRect.height); });
watch(small, () => { animated.value = false; panelOpen.value = false; hovered.value = null; });
function toggleFilters(): void {
  animated.value = true;
  if (small.value) { panelOpen.value = !panelOpen.value; return; }
  const fold = () => { folded.value = !folded.value; return nextTick(); };
  if (results.value) void slideToNewPlace(results.value, fold, folded.value ? 200 : 150);
  else void fold();
  saveFiltersFolded(folded.value);
}

let reading = 0;
async function read(): Promise<void> {
  const request = ++reading;
  try {
    const next = await host.read();
    if (request !== reading) return;
    saved.value = next;
    failed.value = false;
    missing.value = new Set();
  } catch { if (request === reading) failed.value = true; }
  now.value = Date.now();
}
const unsubscribe = host.subscribe(() => {
  saving.value = host.saving();
  rarityBorders.value = host.rarityBorders();
  known.value = host.characterNames();
  if (character.value !== host.currentCharacter()) openedGroup.value = null;
  character.value = host.currentCharacter();
  pickedGroup.value = host.pickedGroup();
  void read();
});

const ownerName = (key: string | null) => key === null ? STORAGE : names.value.get(key) ?? "Character";
const groups = computed(() => saved.value === null ? [] : savedGroups(saved.value));
/** Always a group with a character; null while nothing is saved. */
const group = computed<ItemGroup | null>(() => {
  const playing = saved.value?.characters[character.value ?? ""];
  return [openedGroup.value, pickedGroup.value, playing ? characterGroup(playing) : null]
    .find((each) => each !== null && groups.value.includes(each)) ?? groups.value[0] ?? null;
});
const places = computed(() => PLACES.filter(([id]) => id !== "storage" || group.value === "world"));
const owners = computed(() => Object.entries(saved.value?.characters ?? {})
  .filter(([, snapshot]) => characterGroup(snapshot) === group.value)
  .map(([key, snapshot]) => ({ key, name: ownerName(key), seenAt: snapshot.seenAt }))
  .sort((a, b) => a.name.localeCompare(b.name)));
// A character that was removed, or that is not in the shown world, leaves the list.
watch(owners, (next) => {
  if (owner.value && !next.some(({ key }) => key === owner.value)) owner.value = "";
});
/** The world also changes with the character, and then a place of the old world matches nothing. */
watch(group, () => {
  if (!places.value.some(([id]) => id === place.value)) place.value = "";
});
const hasData = computed(() => saved.value !== null && inventoryHasData(saved.value));
const tiles = computed(() => saved.value === null ? [] : inventoryTiles(saved.value));
const where = computed(() => ({
  // Storage belongs to every character, so the character filter does not hide it there.
  owner: place.value === "storage" ? null : owner.value || null, place: place.value || null, group: group.value,
}));
const choices = computed(() => requirementChoices(tiles.value, type.value === "" ? null : type.value, group.value));
/** One attribute is no choice. */
const attributes = computed(() => choices.value.attributes.length > 1 ? choices.value.attributes : []);
/** A choice that the page does not offer now, such as in another group, has no effect. */
const requirements = computed(() => chosenRequirements.value.filter((level) => choices.value.levels.includes(level)));
const attribute = computed({
  get: () => attributes.value.includes(chosenAttribute.value) ? chosenAttribute.value : "",
  set: (next) => { chosenAttribute.value = next; },
});
watch(type, () => {
  chosenRequirements.value = [];
  chosenAttribute.value = "";
}, { flush: "sync" });
const shown = computed(() => filterInventory(tiles.value, {
  ...where.value, query: query.value, type: type.value === "" ? null : type.value, rarities: rarities.value,
  requirements: requirements.value, attribute: attribute.value || null,
}, ownerName));
/** Gold is no item: only the choice of character, place and group applies to it. */
const gold = computed(() => saved.value === null ? [] : inventoryGold(saved.value, where.value));
const goldOpen = ref(false);
const hasFilters = computed(() => [owner, place, type].some((filter) => filter.value !== "") || rarities.value.length > 0);
const filtered = computed(() => query.value.trim() !== "" || hasFilters.value);
/** One for each kind of filter in use, not for each pressed button. */
const filterCount = computed(() => [owner.value, place.value, type.value, attribute.value].filter((value) => value !== "").length
  + Number(rarities.value.length > 0) + Number(requirements.value.length > 0));
/** The search and the group stay: each has its own way back. */
function resetFilters(): void {
  owner.value = "";
  place.value = "";
  type.value = "";
  rarities.value = [];
  panelOpen.value = false;
  // The button goes away with the last filter, so the focus needs a new place.
  input.value?.focus();
}
function chooseGroup(next: ItemGroup): void {
  host.pickGroup(next);
  pickedGroup.value = next;
  openedGroup.value = null;
  owner.value = "";
  place.value = "";
}
function toggleRarity(id: ItemRarity): void {
  rarities.value = rarities.value.includes(id) ? rarities.value.filter((each) => each !== id) : [...rarities.value, id];
}
function toggleRequirement(level: RequirementLevel): void {
  chosenRequirements.value = requirements.value.includes(level) ? requirements.value.filter((each) => each !== level) : [...requirements.value, level];
}
const selectedIndex = computed(() => shown.value.findIndex((tile) => tile.id === selected.value));
watch(shown, (next) => {
  if (hovered.value !== null && !next.some((tile) => tile.id === hovered.value)) hovered.value = null;
  if (saved.value !== null && selectedIndex.value < 0) selected.value = next[0]?.id ?? null;
});
watch([query, owner, place], () => { feedback.value = ""; selected.value = shown.value[0]?.id ?? null; });

function age(seenAt: string): string {
  const minutes = Math.max(0, Math.floor((now.value - Date.parse(seenAt)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}
const summary = computed(() => {
  const count = `${shown.value.length} item${shown.value.length === 1 ? "" : "s"}`;
  const seenAt = place.value === "storage" ? saved.value?.storage?.seenAt : saved.value?.characters[owner.value]?.seenAt;
  if (seenAt) return `${count} · saved ${age(seenAt)}`;
  const storage = saved.value?.storage;
  return storage && group.value === "world" && place.value === "" && owner.value === "" ? `${count} · storage saved ${age(storage.seenAt)}` : count;
});

const tipTile = computed<InventoryTile | null>(() => {
  const id = hovered.value ?? (keyboard.value ? selected.value : null);
  return id === null ? null : shown.value.find((tile) => tile.id === id) ?? null;
});
const tipPlaces = computed(() => (tipTile.value?.places ?? []).map((each) => ({
  key: `${each.owner}:${each.bag}:${each.slot}`, place: each.owner === null ? bagName(each.bag) : `${ownerName(each.owner)} · ${bagName(each.bag)}`, quantity: each.quantity,
  age: age((each.owner === null ? saved.value?.storage : saved.value?.characters[each.owner])?.seenAt ?? ""),
})));
const tipPosition = ref({ left: "0px", top: "0px" });
/** Beside the tile, on the side with room, and always inside the page. */
async function placeTooltip(): Promise<void> {
  await nextTick();
  const tile = tipTile.value && grid.value?.querySelector<HTMLElement>(`[data-tile="${CSS.escape(tipTile.value.id)}"]`);
  if (!tile || !tooltip.value || !root.value) return;
  const frame = root.value.getBoundingClientRect();
  const at = tile.getBoundingClientRect();
  const size = tooltip.value.getBoundingClientRect();
  const gap = 8;
  const right = at.right + gap;
  const left = right + size.width <= frame.right ? right : Math.max(frame.left, at.left - gap - size.width);
  const top = Math.max(frame.top, Math.min(at.top, frame.bottom - size.height - gap));
  tipPosition.value = { left: `${left - frame.left}px`, top: `${top - frame.top}px` };
}
watch(tipTile, () => { void placeTooltip(); });

const pictureOf = ({ item }: InventoryTile) => item.picture === null ? null : `gw://app/${ITEM_PICTURE_ROUTE(item.picture, itemDyes(item.dye))}`;
const initials = (tile: InventoryTile) => itemTypeName(tile.item.type).slice(0, 2);
const quantityText = (value: number) => value.toLocaleString("en-US");
const tileLabel = (tile: InventoryTile) => `${tile.item.name}${tile.quantity > 1 ? `, ${quantityText(tile.quantity)}` : ""}`;

async function copy(which: "shown" | "all"): Promise<void> {
  if (saved.value === null) return;
  const list = which === "all" ? tiles.value : shown.value;
  try {
    const money = which === "all" ? inventoryGold(saved.value, { owner: null, place: null, group: null }) : gold.value;
    await host.copy(inventoryJson(list, money, saved.value, ownerName));
    feedback.value = `Copied ${list.length} item${list.length === 1 ? "" : "s"} as JSON.`;
  } catch { feedback.value = "The items could not be copied. Try again."; }
}
watch([shown, filtered, hasData, where], () => {
  const { footer } = props.options;
  if (!hasData.value) { footer.secondary(null); return; }
  const character = where.value.owner;
  footer.secondary([
    ...(filtered.value ? [{ label: `Copy ${shown.value.length} shown as JSON`, disabled: shown.value.length === 0, run: () => copy("shown") }] : []),
    { label: "Copy all as JSON", run: () => copy("all") },
    ...(character === null ? [] : [{ label: "Remove this character…", destructive: true, run: () => host.askRemove(character, ownerName(character)) }]),
    { label: "Delete saved items…", destructive: true, run: () => host.askClear() },
  ]);
}, { immediate: true });

async function turnOn(): Promise<void> {
  try { await host.turnOn(); } catch { feedback.value = "Saving could not be turned on. Try again."; }
}

const columns = () => grid.value === null ? 1 : getComputedStyle(grid.value).gridTemplateColumns.split(" ").length;
async function move(step: number): Promise<void> {
  const next = shown.value[listIndexAfter(selectedIndex.value, shown.value.length, step)];
  if (!next) return;
  hovered.value = null;
  keyboard.value = true;
  selected.value = next.id;
  await nextTick();
  grid.value?.querySelector(`[data-tile="${CSS.escape(next.id)}"]`)?.scrollIntoView({ block: "nearest" });
  void placeTooltip();
}
function onKeydown(event: KeyboardEvent): void {
  if (event.isComposing) return;
  if (event.key === "Escape" || isHubBackKey(event)) {
    event.preventDefault();
    if (event.repeat) return;
    if (panelOpen.value) { panelOpen.value = false; filtersButton.value?.focus(); return; }
    if (query.value) query.value = "";
    else props.options.back();
    return;
  }
  if (event.target !== input.value && event.target !== grid.value) return;
  const sideways = !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey
    && (event.key === "ArrowLeft" || event.key === "ArrowRight");
  if (sideways) {
    // With a typed search, ← and → move the caret.
    if (event.target === input.value && query.value) return;
    event.preventDefault();
    panelOpen.value = false;
    void move(event.key === "ArrowLeft" ? -1 : 1);
    return;
  }
  // Home and End keep their meaning for the caret of a typed search.
  if (event.target === input.value && query.value && (event.key === "Home" || event.key === "End")) return;
  const step = listKeyStep(event, listPage(grid.value, grid.value?.querySelector<HTMLElement>("[data-tile]")));
  if (step === null) return;
  event.preventDefault();
  panelOpen.value = false;
  // One row at a time; a step past the last row stays in it.
  const target = Number.isFinite(step) ? selectedIndex.value + step * columns() : step;
  if (!Number.isFinite(target)) void move(step);
  else if (target >= 0 && target < shown.value.length) void move(step * columns());
  else if (Math.abs(step) > 1) void move(step * columns());
}
function onPointer(event: PointerEvent): void {
  const tile = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-tile]") : null;
  hovered.value = tile?.dataset.tile ?? null;
  if (hovered.value !== null) keyboard.value = false;
}
function onGridFocus(): void {
  keyboard.value = hovered.value === null;
  panelOpen.value = false;
}
function choose(id: string): void { selected.value = id; }
function pictureMissing(address: string | null): void {
  if (address !== null) missing.value = new Set([...missing.value, address]);
}

const clock = setInterval(() => { now.value = Date.now(); saving.value = host.saving(); }, 60_000);
onMounted(async () => {
  input.value?.focus();
  if (root.value) sizes.observe(root.value);
  await read();
  await nextTick();
  if (resume && grid.value) grid.value.scrollTop = resume.scroll;
  if (props.options.reveal && selected.value !== null) {
    keyboard.value = true;
    grid.value?.querySelector(`[data-tile="${CSS.escape(selected.value)}"]`)?.scrollIntoView({ block: "nearest" });
  }
});
onBeforeUnmount(() => {
  clearInterval(clock);
  sizes.disconnect();
  unsubscribe();
  reading += 1;
  props.options.onRemember({
    query: query.value, owner: owner.value || null, place: place.value || null,
    type: type.value === "" ? null : type.value, rarities: rarities.value,
    requirements: chosenRequirements.value, attribute: chosenAttribute.value || null, group: openedGroup.value, selected: selected.value, scroll: grid.value?.scrollTop ?? 0,
  });
  props.options.footer.secondary(null);
});
</script>

<template>
  <section ref="root" class="inventory-view" :data-small="small ? '' : undefined" :data-animated="animated ? '' : undefined" @keydown="onKeydown">
    <div class="travel-search inventory-search">
      <label for="inventory-search-input" class="ui-hub-search"><svg class="travel-search-icon" viewBox="0 0 24 24" aria-hidden="true" v-html="HUB_SEARCH_GLYPH"></svg><input id="inventory-search-input" ref="input" v-model="query" @input="panelOpen = false" role="combobox" aria-label="Search items" aria-controls="inventory-grid" aria-autocomplete="list" :aria-expanded="shown.length > 0" :aria-activedescendant="selectedIndex >= 0 ? `inventory-tile-${selectedIndex}` : undefined" placeholder="Search names, attributes and places" autocomplete="off" spellcheck="false"></label>
    </div>

    <div v-if="hasData && saving !== 'on'" class="ui-banner inventory-banner" data-tone="warning" role="status">
      <span>{{ NOT_SAVING[saving] }}</span>
      <button v-if="saving === 'off'" type="button" class="ui-button" @click="turnOn">Turn on saving</button>
    </div>
    <div v-if="hasData" class="inventory-toolbar">
      <button ref="filtersButton" type="button" class="ui-button inventory-filters-button" :aria-expanded="filtersOpen" aria-controls="inventory-panel" @click="toggleFilters">Filters<b v-if="filterCount > 0">{{ filterCount }}<span class="ui-sr-only"> active</span></b><span class="inventory-chevron" aria-hidden="true"></span></button>
      <span class="inventory-summary" :title="summary">{{ summary }}</span>
      <div v-if="gold.length > 0" class="inventory-gold" @pointerenter="goldOpen = true" @pointerleave="goldOpen = false">
        <button type="button" :aria-describedby="goldOpen ? 'inventory-gold-places' : undefined" @focus="goldOpen = true" @blur="goldOpen = false"><span class="ui-sr-only">Gold in total: </span><MoneyAmount :amount="goldTotal(gold)" /></button>
        <div v-if="goldOpen" id="inventory-gold-places" class="inventory-tooltip" role="tooltip">
          <strong>Gold</strong>
          <ul><li v-for="each in gold" :key="each.owner ?? STORAGE"><span>{{ ownerName(each.owner) }}</span><MoneyAmount :amount="each.amount" /></li></ul>
        </div>
      </div>
    </div>
    <div class="inventory-body">
      <div v-if="hasData" id="inventory-panel" class="inventory-panel ui-scroll" :data-open="filtersOpen" :inert="!filtersOpen">
        <div class="inventory-filters">
          <label><span class="ui-sr-only">Character</span><select v-model="owner" class="ui-select" :disabled="place === 'storage'">
            <option value="">All characters</option>
            <option v-for="each in owners" :key="each.key" :value="each.key">{{ each.name }} · {{ age(each.seenAt) }}</option>
          </select></label>
          <label><span class="ui-sr-only">Place</span><select v-model="place" class="ui-select">
            <option v-for="[id, label] in places" :key="id" :value="id">{{ label }}</option>
          </select></label>
          <label><span class="ui-sr-only">Type</span><select v-model="type" class="ui-select">
            <option value="">All types</option>
            <template v-for="group in TYPE_GROUPS" :key="group.id">
              <optgroup v-if="group.types.length > 1" :label="group.label">
                <option :value="group.id">All {{ group.label.toLowerCase() }}</option>
                <option v-for="each in group.types" :key="each.type" :value="each.type">{{ each.label }}</option>
              </optgroup>
              <option v-else :value="group.id">{{ group.label }}</option>
            </template>
          </select></label>
          <label v-if="attributes.length > 0"><span class="ui-sr-only">Attribute</span><select v-model="attribute" class="ui-select">
            <option value="">All attributes</option>
            <option v-for="each in attributes" :key="each" :value="each">{{ each }}</option>
          </select></label>
          <div v-if="groups.length > 1" class="ui-segment" role="group" aria-label="Group of characters">
            <button v-for="id in groups" :key="id" type="button" :aria-pressed="id === group" @click="chooseGroup(id)">{{ ITEM_GROUP_NAMES[id] }}</button>
          </div>
        </div>
        <div class="inventory-status">
          <div class="inventory-toggles inventory-rarities" role="group" aria-label="Rarity">
            <button v-for="[id, label] in RARITIES" :key="id" type="button" :data-rarity="id" :aria-pressed="rarities.includes(id)" @click="toggleRarity(id)">{{ label }}</button>
          </div>
          <div v-if="choices.levels.length > 0" class="inventory-toggles inventory-requirements" role="group" aria-labelledby="inventory-requirements-label">
            <span id="inventory-requirements-label">Requires</span>
            <button v-for="level in choices.levels" :key="level ?? 'none'" type="button" :aria-pressed="requirements.includes(level)" @click="toggleRequirement(level)">{{ level ?? "None" }}</button>
          </div>
          <button v-if="hasFilters" type="button" class="ui-button" @click="resetFilters">Reset filters</button>
        </div>
      </div>

      <div ref="results" class="inventory-results">
        <p v-if="failed" class="ui-empty inventory-empty" role="alert"><strong>Your saved items could not be read</strong><button type="button" class="ui-button" @click="read">Try again</button></p>
        <p v-else-if="saved === null" class="ui-empty inventory-empty" role="status">Reading your saved items…</p>
        <p v-else-if="!hasData" class="ui-empty inventory-empty" role="status"><strong>No items saved yet</strong><span v-if="saving === 'on'">Items appear a few seconds after a character enters an outpost or explorable area. Log in with each character once to see them all.</span><span v-else-if="saving !== 'off'">{{ NOT_SAVING[saving] }}</span><button v-else type="button" class="ui-button" @click="turnOn">Turn on saving</button></p>
        <p v-else-if="shown.length === 0" class="ui-empty inventory-empty" role="status"><strong>No match</strong><span>No saved item matches this search and these filters.</span></p>
        <div v-else id="inventory-grid" ref="grid" class="inventory-grid ui-scroll" role="listbox" aria-label="Items" tabindex="0" :aria-activedescendant="selectedIndex >= 0 ? `inventory-tile-${selectedIndex}` : undefined"
          @pointermove="onPointer" @pointerleave="hovered = null" @scroll.passive="hovered = null" @focus="onGridFocus">
          <div v-for="(tile, index) in shown" :id="`inventory-tile-${index}`" :key="tile.id" :data-tile="tile.id" :data-rarity="rarityBorders ? tile.item.rarity ?? undefined : undefined" :data-active="keyboard && tile.id === selected ? '' : undefined" class="inventory-tile" role="option" :aria-selected="tile.id === selected" :aria-label="tileLabel(tile)" @click="choose(tile.id)">
            <img v-if="pictureOf(tile) !== null && !missing.has(pictureOf(tile)!)" :src="pictureOf(tile)!" alt="" loading="lazy" draggable="false" @error="pictureMissing(pictureOf(tile))">
            <span v-else class="inventory-symbol" aria-hidden="true">{{ initials(tile) }}</span>
            <span v-if="tile.quantity > 1" class="inventory-count" aria-hidden="true">{{ quantityText(tile.quantity) }}</span>
          </div>
        </div>

      </div>
    </div>

    <div v-if="tipTile" ref="tooltip" class="inventory-tooltip" role="tooltip" :style="tipPosition">
      <strong :data-rarity="tipTile.item.rarity ?? undefined">{{ tipTile.item.name }}<template v-if="tipTile.quantity > 1"> × {{ quantityText(tipTile.quantity) }}</template></strong>
      <p v-if="tipTile.item.details.length > 0"><span v-for="([tone, words], index) in tipTile.item.details" :key="index" :data-tone="tone">{{ words }}</span></p>
      <small>{{ itemTypeName(tipTile.item.type) }}<template v-if="professionName(tipTile.item.profession)"> · {{ professionName(tipTile.item.profession) }}</template><template v-if="tipTile.item.customized"> · Customized</template></small>
      <ul><li v-for="each in tipPlaces" :key="each.key"><span>{{ each.place }}<template v-if="tipPlaces.length > 1"> · {{ quantityText(each.quantity) }}</template></span><small>{{ each.age }}</small></li></ul>
    </div>
    <span class="ui-sr-only" role="status" aria-live="polite">{{ feedback }}</span>
    <p v-if="feedback" class="ui-status-line" aria-hidden="true">{{ feedback }}</p>
  </section>
</template>
