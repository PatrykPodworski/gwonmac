/**
 * Item names, details and inventory pictures, read from the player's own Guild
 * Wars installation. Nothing from ArenaNet ships with this application.
 *
 * An item file is a 3D model with its 64 × 64 inventory picture inside. Armor
 * has no file of its own: it names a row of a table that lists the files of
 * each body shape. The archive index takes about 12 MB, so it is dropped again
 * soon after the last read. Decoded pictures stay on disk.
 */
import { readFile } from "node:fs/promises";
import type { CharacterSex, ObservedItem, SavedItem } from "../../shared/inventory.js";
import { ITEM_IS_ARMOR, ITEM_STACKABLE } from "../../shared/inventory.js";
import { ArchiveAssetCache } from "./archive-asset-cache.js";
import { mapPool } from "./async-pool.js";
import { findStream, openArchive, type OpenArchive } from "./gw-archive.js";
import { DecoderRefusal, decodedArchiveBytes, runGwDatDecoder } from "./gw-dat-decoder.js";
import { dyePicture, pictureToBmp } from "./item-picture.js";
import { clientPacksTextAsExpected, colouredItemText, decodeText, decodeTextRecord, plainItemText, textRecords, type TextLookup } from "./item-text.js";
import { decodedIcon, type SkillAssetSource } from "./skill-catalogue.js";
import { englishTextFiles, stringShardIndex } from "./skill-strings.js";

const MAX_STREAM_BYTES = 1024 * 1024;
const MAX_PICTURE_BYTES = 256 * 256 * 4 + 8;
const KEEP_OPEN_MS = 60_000;
/** Local decoder processes at once; the page can ask for hundreds of pictures. */
const DECODERS = 8;

/** The client loads this file by number: one row of model files for each armor piece. */
const ARMOR_TABLE_FILE = 13_290;
const ARMOR_LISTS_PER_GROUP = 220;
const ARMOR_COLUMNS = 11;
const ARMOR_COLUMN = Object.freeze({ male: 0, female: 5, shared: 10 });

const FILE_MAGIC = "ffna";
const FILE_HEADER_BYTES = 5;
const PICTURE_CHUNK = 0xfa3;
const DYE_MASK_CHUNK = 0xfaa;

type ArmorRow = readonly number[];

/** A game file that could not be loaded now. The next try can work, so nothing may be saved as missing. */
export class GameFileError extends Error {}

/**
 * Looks texts up in the client's language files, each read once. A file that
 * the game does not have gives null; one that failed to load is read again.
 */
export function createTextLookup(files: readonly number[], read: (fileId: number) => Promise<Buffer | null>): TextLookup {
  const texts = new Map<number, Promise<readonly Buffer[]>>();
  return async (id, key) => {
    if (!Number.isSafeInteger(id)) return null;
    const { file, record } = stringShardIndex(id);
    const fileId = files[file];
    if (fileId === undefined) return null;
    let records = texts.get(file);
    if (!records) {
      records = loaded(read(fileId)).then((bytes) => bytes === null ? [] : textRecords(bytes));
      texts.set(file, records);
      records.catch((error: unknown) => { if (error instanceof GameFileError) texts.delete(file); });
    }
    const found = (await records)[record];
    return found === undefined ? null : decodeTextRecord(found, key);
  };
}
const loaded = <Value>(reading: Promise<Value>): Promise<Value> =>
  reading.catch((cause: unknown) => { throw new GameFileError("a game file could not be loaded", { cause }); });

/** The text, or null when it is missing or malformed. Rejects when a game file failed to load. */
export async function readableText(units: readonly number[], lookup: TextLookup): Promise<string | null> {
  try {
    return await decodeText(units, lookup);
  } catch (error) {
    if (error instanceof GameFileError) throw error;
    return null;
  }
}

/** Each row is a set of flags and one file number for each low flag that is set. */
export function parseArmorTable(file: Buffer): readonly ArmorRow[] {
  let at = 1;
  for (let list = file.readUInt8(0) * ARMOR_LISTS_PER_GROUP; list > 0; list -= 1) at += 2 + file.readUInt16LE(at) * 2;
  const rows: ArmorRow[] = [];
  while (at + 4 <= file.length) {
    const flags = file.readUInt32LE(at);
    at += 4;
    const row = new Array<number>(ARMOR_COLUMNS).fill(0);
    for (let column = 0; column < ARMOR_COLUMNS; column += 1) {
      if ((flags >>> column & 1) === 0) continue;
      row[column] = file.readUInt32LE(at);
      at += 4;
    }
    rows.push(row);
  }
  return rows;
}

/** The first chunk with this number, or null. A length past the end ends the search. */
export function modelFileChunk(file: Buffer, wanted: number): Buffer | null {
  if (file.toString("latin1", 0, 4) !== FILE_MAGIC) return null;
  for (let at = FILE_HEADER_BYTES; at + 8 <= file.length;) {
    const end = at + 8 + file.readUInt32LE(at + 4);
    if (end > file.length) return null;
    if (file.readUInt32LE(at) === wanted) return file.subarray(at + 8, end);
    at = end;
  }
  return null;
}

const RARITY_TAGS = Object.freeze({
  Common: "common", Enhance: "enhance", Uncommon: "uncommon", Rare: "rare", Unique: "unique",
} as const);
/** The client colours an item's name by its rarity. */
export function itemRarity(name: string): SavedItem["rarity"] {
  const tag = /<c=@Item(\w+)>/u.exec(name)?.[1];
  return tag !== undefined && Object.hasOwn(RARITY_TAGS, tag) ? RARITY_TAGS[tag as keyof typeof RARITY_TAGS] : null;
}

/** What stays open between reads: the archive index and the text and tables read so far. */
interface Opened {
  readonly archive: OpenArchive;
  readonly lookup: TextLookup;
  armor: Promise<readonly ArmorRow[]> | null;
}

export class ItemAssets {
  readonly #source: SkillAssetSource;
  readonly #cache: ArchiveAssetCache;
  readonly #pictures = new Map<string, Promise<Buffer | null>>();
  readonly #waiting: (() => void)[] = [];
  #decoding = 0;
  #opened: Promise<Opened> | null = null;
  #closing: ReturnType<typeof setTimeout> | null = null;

  constructor(source: SkillAssetSource) {
    this.#source = source;
    this.#cache = new ArchiveAssetCache(source.cacheRoot, source.store);
  }

  /** Turns what the game window read into the readable items this Mac saves. Rejects when a game file failed to load. */
  async describe(items: readonly ObservedItem[], sex: CharacterSex | null): Promise<readonly SavedItem[]> {
    const opened = await this.#open();
    const saved = new Array<SavedItem>(items.length);
    await mapPool(items.map((_, index) => index), DECODERS, async (index) => {
      const item = items[index]!;
      const name = await readableText(item.name, opened.lookup);
      const details = await readableText(item.info, opened.lookup);
      saved[index] = {
        bag: item.bag, slot: item.slot, modelId: item.modelId, type: item.type, quantity: item.quantity,
        stackable: (item.interaction & ITEM_STACKABLE) !== 0,
        name: (name && plainItemText(name)) || `Unknown item ${item.modelId}`, details: details === null ? [] : colouredItemText(details),
        rarity: name === null ? null : itemRarity(name), value: item.value, profession: item.profession,
        customized: item.customized, dye: item.dye, picture: await this.#pictureFile(opened, item, sex),
      };
    });
    return saved;
  }

  /** One inventory picture in its dye colours as a BMP, or null when that file has none. */
  picture(fileId: number, dyes: number): Promise<Buffer | null> {
    const name = `item-pictures/${fileId}-${dyes}.bmp`;
    const existing = this.#pictures.get(name);
    if (existing) return existing;
    const request = this.#decodePicture(name, fileId, dyes).catch(() => null).finally(() => this.#pictures.delete(name));
    this.#pictures.set(name, request);
    return request;
  }

  async #pictureFile(opened: Opened, item: ObservedItem, sex: CharacterSex | null): Promise<number | null> {
    const isKnown = (fileId: number | undefined) => fileId !== undefined && fileId !== 0 && opened.archive.index.has(fileId);
    if ((item.interaction & ITEM_IS_ARMOR) === 0) return isKnown(item.modelFile) ? item.modelFile : null;
    opened.armor ??= loaded(this.#file(opened.archive, ARMOR_TABLE_FILE)).then((file) => file === null ? [] : parseArmorTable(file));
    const rows = await opened.armor.catch((error: unknown) => {
      if (!(error instanceof GameFileError)) return [];
      opened.armor = null;
      throw error;
    });
    const row = rows[item.modelFile];
    if (row === undefined) return null;
    const own = sex === "female" ? [ARMOR_COLUMN.female, ARMOR_COLUMN.male] : [ARMOR_COLUMN.male, ARMOR_COLUMN.female];
    return [ARMOR_COLUMN.shared, ...own].map((column) => row[column]).find(isKnown) ?? null;
  }

  async #decodePicture(cached: string, fileId: number, dyes: number): Promise<Buffer | null> {
    try {
      return await this.#cache.read(cached);
    } catch {
      // Not decoded yet.
    }
    const { archive } = await this.#open();
    const file = await this.#file(archive, fileId);
    const decoded = (chunk: Buffer) => this.#decode(chunk, "--texture", MAX_PICTURE_BYTES,
      (output) => decodedIcon(output));
    const texture = file && modelFileChunk(file, PICTURE_CHUNK);
    if (!texture) return null;
    const mask = dyes === 0 ? null : modelFileChunk(file, DYE_MASK_CHUNK);
    const plain = await decoded(texture);
    const colours = mask === null ? null : await decoded(mask).catch(() => null);
    const picture = pictureToBmp(colours === null ? plain : dyePicture(plain, colours, dyes));
    // Without its dyes the picture is only a stand-in, so the next request tries again.
    if (mask === null || colours !== null) await this.#cache.write(cached, picture);
    return picture;
  }

  #open(): Promise<Opened> {
    if (this.#closing) clearTimeout(this.#closing);
    this.#closing = setTimeout(() => { this.#opened = null; }, KEEP_OPEN_MS);
    this.#closing.unref();
    if (this.#opened) return this.#opened;
    const opening = this.#read();
    this.#opened = opening;
    opening.catch(() => { if (this.#opened === opening) this.#opened = null; });
    return opening;
  }

  async #read(): Promise<Opened> {
    const wasm = await readFile(this.#source.wasmPath);
    const files = clientPacksTextAsExpected(wasm) ? englishTextFiles(wasm) : null;
    if (files === null) throw new Error("this Guild Wars build stores its text in another way");
    const archive = await openArchive((offset, length) => this.#source.store.readRange(offset, length));
    return { archive, lookup: createTextLookup(files, (fileId) => this.#file(archive, fileId)), armor: null };
  }

  /** The first stream of a file, unpacked, or null when it is missing, too large or damaged. Rejects when it could not be loaded now. */
  async #file(archive: OpenArchive, fileId: number): Promise<Buffer | null> {
    const stream = findStream(archive.files, archive.index, fileId);
    if (!stream || stream.size > MAX_STREAM_BYTES) return null;
    const bytes = await this.#source.store.readRange(stream.offset, stream.size);
    if (!stream.compressed) return Buffer.from(bytes);
    return this.#decode(bytes, "--raw", MAX_STREAM_BYTES + 8, (decoded) => decodedArchiveBytes(decoded, MAX_STREAM_BYTES))
      .catch((error: unknown) => { if (error instanceof DecoderRefusal) return null; throw error; });
  }

  async #decode<Output>(input: Uint8Array, mode: "--raw" | "--texture", maxOutput: number, parse: (output: Uint8Array) => Output) {
    if (this.#decoding >= DECODERS) await new Promise<void>((resolve) => this.#waiting.push(resolve));
    else this.#decoding += 1;
    try {
      return await runGwDatDecoder(this.#source.decoderPath, input, { args: [mode], maxOutput, parse });
    } finally {
      const next = this.#waiting.shift();
      if (next) next();
      else this.#decoding -= 1;
    }
  }
}
