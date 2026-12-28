/**
 * Turns a local inventory dump into a readable character report: item, skill
 * and quest text decoded from the client's own files. Offline analysis for the
 * item-reader spike; it starts no game. With an output path it also writes the
 * report as one searchable page. Both hold account data, so keep them ignored.
 *
 * An encoded string is a tree: a string id, an optional record key, and
 * arguments. A keyed record is RC4 text whose key derivation comes from the
 * client's TextDecode.cpp and CptRc4.cpp code paths.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { ChunkStore } from "../src/main/core/chunk-store.js";
import { fileIdIndex, findStream, parseArchiveHeader, parseSlot, readFileTable } from "../src/main/core/gw-archive.js";
import { readPublishedClientManifest } from "../src/main/core/published-client.js";
import { decodedShard, SkillAssets } from "../src/main/core/skill-catalogue.js";
import { findLanguageFileIds, stringShardIndex } from "../src/main/core/skill-strings.js";
import { runGwDatDecoder } from "../src/main/core/gw-dat-decoder.js";
import { readSleb, readUleb, sectionById, splitSections } from "../src/main/core/wasm-binary.js";
import { ATTRIBUTE_BY_ID, PROFESSION_BY_ID, PROFESSIONS } from "../src/shared/builds/heroes.js";
import { guildWarsMapName } from "../src/shared/guild-wars-map-names.js";
import type { InventoryItem, InventoryQuestLog } from "../src/renderer/companion-inventory-snapshot.js";

const DECODER = path.resolve("build/native/gw-dat-decode");
const CHARSET_ADDRESS = 1_417_854;
const rotl = (value: number, bits: number) => (value << bits | value >>> (32 - bits)) >>> 0;

/** The client's reduced SHA-1 step over the eight key bytes, repeated to 20. */
function deriveKey(key: bigint): Buffer {
  const seed = Buffer.alloc(8);
  seed.writeBigUInt64LE(key);
  const out = Buffer.from(Array.from({ length: 20 }, (_, index) => seed[index % 8]!));
  const [w0, w1, w2, w3, w4] = [0, 4, 8, 12, 16].map((at) => out.readUInt32LE(at)) as [number, number, number, number, number];
  const a = w0 - 1_615_554_381 >>> 0;
  const ra = rotl(a, 30);
  const b = w1 + rotl(a, 5) + 1_722_862_861 >>> 0;
  const rb = rotl(b, 30);
  const c = w2 + ((a & 572_662_306) ^ 2_079_550_178) + rotl(b, 5) - 214_083_945 >>> 0;
  const d = w3 + ((b & (ra ^ 1_506_887_872)) ^ 1_506_887_872) + rotl(c, 5) - 696_916_869 >>> 0;
  [w0 + w4 + ((c & (rb ^ ra)) ^ ra) + rotl(d, 5) - 1_269_579_175, w1 + d, w2 + rotl(c, 30), w3 + rb, w4 + ra]
    .forEach((word, index) => out.writeUInt32LE(word >>> 0, index * 4));
  return out;
}

function rc4(key: Uint8Array, data: Uint8Array): Uint8Array {
  const state = Uint8Array.from({ length: 256 }, (_, index) => index);
  for (let i = 0, j = 0; i < 256; i += 1) {
    j = j + state[i]! + key[i % key.length]! & 255;
    [state[i], state[j]] = [state[j]!, state[i]!];
  }
  let i = 0;
  let j = 0;
  return data.map((byte) => {
    i = i + 1 & 255;
    j = j + state[i]! & 255;
    [state[i], state[j]] = [state[j]!, state[i]!];
    return byte ^ state[state[i]! + state[j]! & 255]!;
  });
}

function decodeRecord(record: Uint8Array, key: bigint, charset: readonly number[]): string {
  const view = new DataView(record.buffer, record.byteOffset, record.byteLength);
  const base = view.getUint16(2, true);
  const width = record[4]!;
  const payload = key === 0n ? record.subarray(6) : rc4(deriveKey(key), record.subarray(6));
  if (base === 0 && width === 16) return Buffer.from(payload).toString("utf16le").replace(/\0.*$/su, "");
  let bits = 0;
  let held = 0;
  let text = "";
  for (const byte of payload) {
    held |= byte << bits;
    bits += 8;
    while (bits >= width) {
      const value = held & (1 << width) - 1;
      held >>>= width;
      bits -= width;
      if (value === 0) return text;
      text += String.fromCharCode(value < 32 ? charset[value]! : base - 32 + value);
    }
  }
  return text;
}

/** The 32-entry frequent-character table in the client's static data. */
function readCharset(wasm: Uint8Array): readonly number[] {
  const bytes = sectionById(splitSections(wasm), 11);
  const cursor = { offset: 0 };
  for (let count = readUleb(bytes, cursor); count > 0; count -= 1) {
    cursor.offset += 2;
    const address = readSleb(bytes, cursor);
    cursor.offset += 1;
    const size = readUleb(bytes, cursor);
    const at = cursor.offset + CHARSET_ADDRESS - address;
    if (address <= CHARSET_ADDRESS && CHARSET_ADDRESS + 64 <= address + size) {
      return Array.from({ length: 32 }, (_, index) => bytes[at + index * 2]! | bytes[at + index * 2 + 1]! << 8);
    }
    cursor.offset += size;
  }
  throw new Error("character table not found");
}

async function openText(profile: string) {
  const game = path.join(profile, "game");
  const manifest = await readPublishedClientManifest(path.join(game, "artifacts/manifest.json"));
  const store = new ChunkStore({
    chunksDir: path.join(game, "chunks"), size: manifest.size, chunkSize: manifest.chunkSize,
    chunkHashes: [...manifest.chunkHashes], compression: manifest.compressionMode,
  });
  const wasm = await readFile(path.join(game, "artifacts/Gw.jspi.wasm"));
  const headerBytes = await store.readRange(0, 32);
  const header = parseArchiveHeader(() => headerBytes);
  const table = await store.readRange(header.tableOffset, header.tableSize);
  const files = readFileTable((offset, length) =>
    table.subarray(offset - header.tableOffset, offset - header.tableOffset + length), header);
  const slot = parseSlot(files.bytes, 2);
  const indexBytes = await store.readRange(slot.offset, slot.size);
  const index = fileIdIndex((offset, length) =>
    indexBytes.subarray(offset - slot.offset, offset - slot.offset + length), files);
  // The shared finder reads 99 files per language. The current client has a
  // 100th, which the finder returns as the start of the next row.
  const languages = findLanguageFileIds(wasm);
  const english = languages && [...languages[0]!, languages[1]![0]!];
  if (!english) throw new Error("language table not found");
  const charset = readCharset(wasm);
  const shards = new Map<number, Promise<readonly Uint8Array[]>>();
  const shard = (file: number) => {
    let loaded = shards.get(file);
    if (!loaded) {
      loaded = (async () => {
        const stream = findStream(files, index, english[file]!);
        if (!stream) throw new Error("text file missing");
        const bytes = await runGwDatDecoder(DECODER,
          await store.readRange(stream.offset, stream.size), { args: ["--raw"], maxOutput: 16 * 1024 * 1024, parse: decodedShard });
        const records: Uint8Array[] = [];
        for (let at = 0; records.length < 1_024 && at + 6 <= bytes.length; at += bytes.readUInt16LE(at)) {
          records.push(bytes.subarray(at, at + bytes.readUInt16LE(at)));
        }
        return records;
      })();
      shards.set(file, loaded);
    }
    return loaded;
  };
  const lookup = async (id: number, key: bigint) => {
    const { file, record } = stringShardIndex(id);
    if (file >= english.length) return `<string ${id}>`;
    const bytes = (await shard(file))[record];
    return bytes ? decodeRecord(bytes, key, charset) : `<string ${id}>`;
  };
  const skills = new SkillAssets({
    store, wasmPath: path.join(game, "artifacts/Gw.jspi.wasm"), decoderPath: DECODER, cacheRoot: path.resolve("temp/skill-cache"),
  });
  return { lookup, skills };
}

type Lookup = Awaited<ReturnType<typeof openText>>["lookup"];

async function decode(units: readonly number[], lookup: Lookup): Promise<string> {
  let at = 0;
  const number = () => {
    let value = 0n;
    for (;;) {
      const unit = units[at++];
      if (unit === undefined) return value;
      value = value * 0x7f00n + BigInt((unit & 0x7fff) - 0x100);
      if ((unit & 0x8000) === 0) return value;
    }
  };
  const literal = () => {
    let text = "";
    while (at < units.length && units[at] !== 1) text += String.fromCharCode(units[at++]!);
    at += 1;
    return text;
  };
  const sequence = async (): Promise<string> => {
    let text = "";
    while (at < units.length) {
      const unit = units[at]!;
      if (unit === 1) { at += 1; return text; }
      if (unit === 2) { at += 1; continue; }
      if (unit === 3) { at += 1; text += literal(); continue; }
      const id = Number(number());
      // A key follows only when the next unit is above every argument marker.
      const key = at < units.length && units[at]! > 0x10f ? number() : 0n;
      let part = await lookup(id, key);
      while (at < units.length && units[at]! >= 4) {
        const marker = units[at++]!;
        if (marker >= 0x10a && marker <= 0x10c) part = part.replaceAll(`%str${marker - 0x109}%`, await sequence());
        else if (marker >= 0x107 && marker <= 0x109) part = part.replaceAll(`%str${marker - 0x106}%`, literal());
        else part = part.replaceAll(`%num${marker - 0x100}%`, String(number()));
      }
      text += part;
    }
    return text;
  };
  return sequence();
}

/** Display names for the reader's bag numbers, checked against the live game. */
const LOCATIONS: Readonly<Record<number, string>> = {
  1: "Backpack", 2: "Belt Pouch", 3: "Bag 1", 4: "Bag 2", 5: "Equipment Pack", 6: "Material Storage", 7: "Unclaimed Items",
  8: "Storage I", 9: "Storage II", 10: "Storage III", 11: "Storage IV", 12: "Storage V", 13: "Storage VI", 14: "Anniversary Storage",
  15: "Storage VII", 16: "Storage VIII", 17: "Storage IX", 18: "Storage X", 19: "Storage XI", 20: "Storage XII", 21: "Storage XIII",
  22: "Equipped",
};
/** GWCA item types. Most were not seen in a live dump yet. */
const ITEM_TYPES: Readonly<Record<number, string>> = {
  0: "Salvage", 2: "Axe", 3: "Bag", 4: "Boots", 5: "Bow", 6: "Bundle", 7: "Chest armor", 8: "Upgrade component", 9: "Usable",
  10: "Dye", 11: "Material or coin", 12: "Offhand", 13: "Gloves", 15: "Hammer", 16: "Headpiece", 17: "Holiday item", 18: "Key",
  19: "Leggings", 20: "Gold coin", 21: "Quest item", 22: "Wand", 24: "Shield", 26: "Staff", 27: "Sword", 29: "Kit", 30: "Trophy",
  31: "Scroll", 32: "Daggers", 33: "Present", 34: "Miniature", 35: "Scythe", 36: "Spear", 43: "Book", 44: "Costume", 45: "Costume headpiece",
};
const RARITIES: Readonly<Record<string, string>> = {
  Common: "common", Enhance: "enhance", Uncommon: "uncommon", Rare: "rare", Unique: "unique",
};

/** Resolves the client's plural marks and removes its colour and layout tags. */
function plain(source: string, plural = false): string {
  const [singular = "", ...plurals] = source.split("[plur]");
  const inflect = (part: string, many: boolean) => part
    .replace(/(\S+)\[pl:"([^"]*)"\]/gu, (_, word: string, other: string) => many ? other : word)
    .replace(/\b(\d+) ([^\n<[]*)\[s\]/gu, (_, count: string, word: string) => `${count} ${word}${count === "1" ? "" : "s"}`)
    .replaceAll("[s]", many ? "s" : "");
  return (inflect(singular, plural) + plurals.map((part) => inflect(part, true)).join(""))
    .replace(/^((?:<[^>]*>)*)\[u\]\d+ /u, "$1")
    .replace(/<brx?>|<p>/gu, "\n").replace(/<[^>]*>/gu, "")
    .replaceAll("[lbracket]", "[").replaceAll("[rbracket]", "]").replaceAll("[null]", "").replaceAll("[b]", "")
    .replaceAll("%%", "%").replace(/\n{3,}/gu, "\n\n").trim();
}

/** Completed objectives start with `{sc}`, open ones with `{s}`. */
const objectivesOf = (source: string) => [...source.matchAll(/\{(sc?)\}([^{]*)/gu)]
  .map(([, mark, body]) => ({ done: mark === "sc", text: plain(body!) }));

const mapName = (id: number) => {
  const name = guildWarsMapName(id);
  return name.startsWith("Unknown map") ? null : name;
};

/** What the probe copies from the existing Tools party observation. */
type CharacterDump = Readonly<{
  professions: readonly number[] | null; skills: readonly number[] | null;
  attributes: readonly (readonly [number, number])[] | null; learned: readonly number[] | null;
}>;

async function describeCharacter(dump: CharacterDump, assets: SkillAssets) {
  const read = await assets.catalogue();
  const byId = new Map(("skills" in read ? read.skills : []).map((skill) => [skill.id, skill]));
  const professionName = (id: number) => {
    const key = PROFESSION_BY_ID.get(id);
    return key ? PROFESSIONS[key].name : null;
  };
  const words = (name: string) => name.replace(/(?<=[a-z])(?=[A-Z])/gu, " ");
  const bar = dump.skills ?? [];
  const ids = [...new Set([...bar, ...dump.learned ?? []])].filter((id) => id !== 0);
  return {
    professions: dump.professions?.map(professionName).filter((name) => name !== null) ?? null,
    skills: dump.learned === null && dump.skills === null ? null : ids.map((id) => {
      const skill = byId.get(id);
      return {
        skillId: id, name: skill?.name ?? `Unknown skill ${id}`, barSlot: bar.includes(id) ? bar.indexOf(id) + 1 : null,
        profession: skill?.profession ? PROFESSIONS[skill.profession].name : null,
        attribute: skill?.attribute ? words(skill.attribute) : null, type: skill?.type ?? null, elite: skill?.elite ?? null,
        description: skill?.description ? plain(skill.description) : null,
      };
    }),
    attributes: dump.attributes?.map(([id, rank]) => {
      const name = ATTRIBUTE_BY_ID.get(id);
      return { attributeId: id, name: name ? words(name) : `Unknown attribute ${id}`, rank };
    }) ?? null,
  };
}

const [dump, page, profile = "temp/gw-profile"] = process.argv.slice(2);
if (!dump) throw new Error("usage: inventory-names.ts DUMP.json [PAGE.html] [PROFILE]");
const { lookup, skills } = await openText(profile);
const state = JSON.parse(await readFile(dump, "utf8")) as {
  at?: string; mapId: number; characterKey: string; overflow: boolean; rejected: number;
  items: readonly InventoryItem[]; questLog?: InventoryQuestLog | null; character?: CharacterDump | null;
};
const items = [];
for (const item of state.items) {
  const name = await decode(item.completeName, lookup);
  items.push({
    name: plain(name, item.quantity > 1), quantity: item.quantity, location: LOCATIONS[item.bag] ?? `Bag ${item.bag}`, slot: item.slot + 1,
    type: ITEM_TYPES[item.type] ?? `Type ${item.type}`, rarity: RARITIES[/<c=@Item(\w+)>/u.exec(name)?.[1] ?? ""] ?? null,
    details: plain(await decode(item.info, lookup)), customized: item.customized, value: item.value,
    modelId: item.modelId, modelFile: item.modelFile, modifiers: item.modifiers.map((word) => word.toString(16).padStart(8, "0")),
  });
}
const quests = [];
for (const quest of state.questLog?.quests ?? []) {
  quests.push({
    questId: quest.questId, name: plain(await decode(quest.name, lookup)), selected: quest.questId === state.questLog?.active,
    completed: (quest.logState & 2) !== 0,
    region: plain(await decode(quest.location, lookup)), giver: plain(await decode(quest.npc, lookup)) || null,
    startMap: mapName(quest.mapFrom), targetMap: mapName(quest.mapTo), marker: quest.marker, logState: quest.logState,
    // Null means the client has not loaded the text, not that there is none.
    objectives: quest.objectives.length === 0 ? null : objectivesOf(await decode(quest.objectives, lookup)),
    description: quest.description.length === 0 ? null : plain(await decode(quest.description, lookup)),
  });
}
const report = {
  at: state.at ?? null, map: mapName(state.mapId), characterKey: state.characterKey,
  complete: !state.overflow && state.rejected === 0,
  character: state.character ? await describeCharacter(state.character, skills) : null,
  items, quests: state.questLog ? quests : null,
};
if (page) {
  const template = await readFile(new URL("./inventory-view.html", import.meta.url), "utf8");
  // An escaped "<" keeps item text from closing the data element.
  await writeFile(page, template.replace("__REPORT__", () => JSON.stringify(report).replaceAll("<", "\\u003c")), { mode: 0o600 });
}
console.log(JSON.stringify(report, null, 1));
