/**
 * Strict decoder for the item reader's kernel publication.
 *
 * It returns the raw facts of every bag, equipped and storage item, and of the
 * quest log: ids, modifiers and encoded names. It names nothing and judges nothing; text and
 * upgrade tables belong to the consumer. A malformed publication is refused
 * as a whole, so a dump is never a partial inventory that looks complete.
 */
import { COMPANION_ABI } from "../shared/companion-abi.js";
import type { CharacterSex, ObservedGold } from "../shared/inventory.js";
import { createCompanionRegionInstallation } from "./companion-region-installation.js";

const ABI = COMPANION_ABI.inventory;
const MAGIC = 0x5649_5747;
const FLAGS = Object.freeze({ ready: 1, loading: 2, overflow: 4, quests: 8, appearance: 16, preSearing: 32, gold: 64, accord: 128 });
/** The lowest bit of the appearance word; armor pictures depend on it. */
const APPEARANCE_FEMALE = 1;
const BAGS_AT = 72;
const ITEMS_AT = BAGS_AT + ABI.bags * 20;
const QUESTS_AT = ITEMS_AT + ABI.items * 64;
const QUEST_BYTES = 44;
/** Magic, ABI and sequence; everything after them is the publication's content. */
const SEQUENCE_END = 12;
const POOL_AT = QUESTS_AT + ABI.quests * QUEST_BYTES;
/** The kernel publishes about once a second; a paused game is not a dead one. */
const STALE_AFTER_MS = 10_000;

export type InventoryBag = Readonly<{
  bag: number; type: number; index: number; containerItem: number; itemsCount: number; capacity: number;
}>;
export type InventoryItem = Readonly<{
  itemId: number; bag: number; slot: number;
  /** Cross-checks between the item, its bag and the global item array. */
  checks: Readonly<{ bag: boolean; slot: boolean; itemArray: boolean }>;
  customized: boolean; modelFile: number; modelId: number; type: number; dye: readonly number[];
  value: number; interaction: number; quantity: number; equipped: number; profession: number;
  salvage: number; modifiers: readonly number[];
  /** Encoded client text as UTF-16 units; empty when the game stores none. */
  name: readonly number[]; completeName: readonly number[]; singleName: readonly number[]; info: readonly number[];
}>;
export type InventoryQuest = Readonly<{
  questId: number;
  /** The client's raw state bits. Bit 1 is the log's "(Completed)"; the others are not proved. */
  logState: number;
  mapFrom: number; mapTo: number;
  /** Null when the client stores no map marker for the quest. */
  marker: Readonly<{ x: number; y: number }> | null;
  /** Encoded client text. The client fills the last two on request, so empty means not loaded. */
  location: readonly number[]; name: readonly number[]; npc: readonly number[];
  description: readonly number[]; objectives: readonly number[];
}>;
/** `active` is the id of the quest selected in the log, or null. */
export type InventoryQuestLog = Readonly<{ active: number | null; quests: readonly InventoryQuest[] }>;
export type CompanionInventoryState =
  | Readonly<{ status: "waiting"; reason: "unavailable" | "loading" | "snapshot" | "stale" }>
  | Readonly<{
    status: "ready"; sequence: number; mapId: number; instanceType: number; characterKey: string;
    /** The body shape of the character, or null when the account's record of it could not be read. */
    sex: CharacterSex | null;
    /** The character has not gone through the Searing, so it cannot trade or store items. */
    preSearing: boolean;
    /** In Melandru's Accord, which has no storage and no trade. Null when the account's record could not be read. */
    accord: boolean | null;
    /** Null when the amounts could not be read. The storage amount counts only with its bags loaded. */
    gold: ObservedGold | null;
    overflow: boolean; itemArraySize: number; rejected: number;
    bags: readonly InventoryBag[]; items: readonly InventoryItem[];
    /** Null when the quest log could not be read. */
    questLog: InventoryQuestLog | null;
  }>;

const waiting = <Reason extends "unavailable" | "loading" | "snapshot" | "stale">(reason: Reason) =>
  Object.freeze({ status: "waiting" as const, reason });
const hex = (word: number) => word.toString(16).padStart(8, "0");

function readBags(view: DataView): readonly InventoryBag[] {
  const bags: InventoryBag[] = [];
  for (let bag = 0; bag < ABI.bags; bag += 1) {
    const word = (index: number) => view.getUint32(BAGS_AT + bag * 20 + index * 4, true);
    if ((word(0) & 0x8000_0000) === 0) continue;
    bags.push(Object.freeze({
      bag, type: word(0) & 0xffff, index: word(1), containerItem: word(2), itemsCount: word(3), capacity: word(4),
    }));
  }
  return Object.freeze(bags);
}

/** Reads pool lists; `valid` turns false when one leaves the used part. */
function poolReader(view: DataView, poolUsed: number) {
  const reader = {
    valid: true,
    list(packed: number, unitBytes: 2 | 4): readonly number[] {
      const start = packed >>> 16;
      const count = packed & 0xffff;
      if (start + Math.ceil(count * unitBytes / 4) > poolUsed) { reader.valid = false; return Object.freeze([]); }
      return Object.freeze(Array.from({ length: count }, (_, index) => {
        const at = POOL_AT + start * 4 + index * unitBytes;
        return unitBytes === 4 ? view.getUint32(at, true) : view.getUint16(at, true);
      }));
    },
  };
  return reader;
}

/** Null when a list points outside the used part of the pool. */
function readItem(view: DataView, row: number, poolUsed: number): InventoryItem | null {
  const word = (index: number) => view.getUint32(ITEMS_AT + row * 64 + index * 4, true);
  const pool = poolReader(view, poolUsed);
  const { list } = pool;
  const item = Object.freeze({
    itemId: word(0), bag: word(1) >>> 16, slot: word(1) & 0xffff,
    checks: Object.freeze({ bag: (word(2) & 1) !== 0, slot: (word(2) & 2) !== 0, itemArray: (word(2) & 4) !== 0 }),
    customized: (word(2) & 8) !== 0,
    modelFile: word(3), modelId: word(7), type: word(4) & 0xff,
    dye: Object.freeze([word(4) >>> 8 & 0xff, word(4) >>> 16 & 0xff, word(4) >>> 24]),
    value: word(5) & 0xffff, interaction: word(6),
    quantity: word(8) & 0xffff, equipped: word(8) >>> 16 & 0xff, profession: word(8) >>> 24,
    // The top byte is client padding; it changes with every login.
    salvage: word(9) & 0xff_ffff, modifiers: list(word(10), 4),
    name: list(word(11), 2), completeName: list(word(12), 2), singleName: list(word(13), 2), info: list(word(14), 2),
  });
  return pool.valid && item.bag < ABI.bags ? item : null;
}

/** Null when a list points outside the used part of the pool. */
function readQuest(view: DataView, row: number, poolUsed: number): InventoryQuest | null {
  const at = QUESTS_AT + row * QUEST_BYTES;
  const word = (index: number) => view.getUint32(at + index * 4, true);
  const pool = poolReader(view, poolUsed);
  const { list } = pool;
  const x = view.getFloat32(at + 16, true);
  const y = view.getFloat32(at + 20, true);
  const quest = Object.freeze({
    questId: word(0), logState: word(1), mapFrom: word(2), mapTo: word(3),
    marker: Number.isFinite(x) && Number.isFinite(y) ? Object.freeze({ x, y }) : null,
    location: list(word(6), 2), name: list(word(7), 2), npc: list(word(8), 2),
    description: list(word(9), 2), objectives: list(word(10), 2),
  });
  return pool.valid ? quest : null;
}

/**
 * A reader that decodes each publication once, however often it is polled.
 * The kernel publishes every second while items rarely change, so an unchanged
 * body keeps its decoded lists and only the sequence advances.
 */
export function createCompanionInventoryReader() {
  let decoded: CompanionInventoryState & { status: "ready" } | null = null;
  let body: Uint32Array | null = null;
  return function readCompanionInventory(buffer: ArrayBuffer, pointer: number): CompanionInventoryState {
    if (!Number.isInteger(pointer) || pointer <= 0 || pointer % 4 !== 0
      || pointer + ABI.bytes > buffer.byteLength) return waiting("unavailable");
    const view = new DataView(buffer, pointer, ABI.bytes);
    const word = (index: number) => view.getUint32(index * 4, true);
    const sequence = word(2);
    if ((sequence & 1) !== 0 || word(0) !== MAGIC || word(1) !== ABI.abi || word(4) !== ABI.bytes) {
      return waiting("snapshot");
    }
    const flags = word(3);
    if ((flags & FLAGS.ready) === 0) {
      return waiting((flags & FLAGS.loading) !== 0 ? "loading" : "unavailable");
    }
    if (decoded?.sequence === sequence) return decoded;
    const words = new Uint32Array(buffer, pointer + SEQUENCE_END, (ABI.bytes - SEQUENCE_END) / 4);
    if (decoded !== null && body !== null && words.every((value, index) => value === body![index])) {
      decoded = Object.freeze({ ...decoded, sequence });
      return decoded;
    }
    const itemCount = word(9);
    const poolUsed = word(10);
    const questCount = word(13);
    if ((flags & ~(FLAGS.ready | FLAGS.overflow | FLAGS.quests | FLAGS.appearance | FLAGS.preSearing | FLAGS.gold | FLAGS.accord)) !== 0
      || itemCount > ABI.items || questCount > ABI.quests
      || poolUsed > ABI.poolWords || (word(7) === 0 && word(8) === 0)) return waiting("snapshot");
    const items: InventoryItem[] = [];
    for (let row = 0; row < itemCount; row += 1) {
      const item = readItem(view, row, poolUsed);
      if (item === null) return waiting("snapshot");
      items.push(item);
    }
    const quests: InventoryQuest[] = [];
    for (let row = 0; row < questCount; row += 1) {
      const quest = readQuest(view, row, poolUsed);
      if (quest === null) return waiting("snapshot");
      quests.push(quest);
    }
    decoded = Object.freeze({
      status: "ready" as const, sequence, mapId: word(5), instanceType: word(6),
      characterKey: `${hex(word(8))}${hex(word(7))}`,
      preSearing: (flags & FLAGS.preSearing) !== 0,
      accord: (flags & FLAGS.appearance) === 0 ? null : (flags & FLAGS.accord) !== 0,
      gold: (flags & FLAGS.gold) === 0 ? null : Object.freeze({ character: word(16), storage: word(17) }),
      sex: (flags & FLAGS.appearance) === 0 ? null : (word(15) & APPEARANCE_FEMALE) !== 0 ? "female" as const : "male" as const,
      overflow: (flags & FLAGS.overflow) !== 0, itemArraySize: word(11), rejected: word(12),
      bags: readBags(view), items: Object.freeze(items),
      questLog: (flags & FLAGS.quests) === 0 ? null
        : Object.freeze({ active: word(14) || null, quests: Object.freeze(quests) }),
    });
    body = words.slice();
    return decoded;
  };
}

export function createInventoryObservationInstallation(available: boolean) {
  return createCompanionRegionInstallation<CompanionInventoryState>({
    available,
    name: "inventory",
    bytes: ABI.bytes,
    waiting: waiting("unavailable"),
    stale: waiting("stale"),
    freshness: { staleAfterMs: STALE_AFTER_MS },
    sameReadyState: (previous, next) => previous.status === "ready" && next.status === "ready"
      && previous.items === next.items && previous.characterKey === next.characterKey,
  });
}
