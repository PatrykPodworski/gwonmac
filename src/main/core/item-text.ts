/**
 * Decodes the item text that Guild Wars keeps in memory.
 *
 * An encoded string is a tree: a string id, an optional record key, and
 * arguments that are numbers, literals or more encoded strings. A keyed record
 * is RC4 text. The key derivation and the character packing follow the
 * client's own TextDecode.cpp and CptRc4.cpp code paths.
 */
import { ITEM_TONES, type ItemTextPart, type ItemTone } from "../../shared/inventory.js";

/** The client's table of the 32 most used characters, which packed records count from. */
const FREQUENT_CHARACTERS = "\u00000123456strnum()[]<>%#/:-'\" ,.!\n";
const RECORD_HEADER_BYTES = 6;
/** Nothing an item shows comes near this depth; the bound stops hostile input. */
const MAX_DEPTH = 32;
/** Far more than any item says; repeated arguments could otherwise double the text without end. */
const MAX_TEXT_LENGTH = 16_384;

/** The packed form changed when the client no longer carries the table. */
export const clientPacksTextAsExpected = (wasm: Buffer): boolean =>
  wasm.includes(Buffer.from(FREQUENT_CHARACTERS, "utf16le"));

const rotl = (value: number, bits: number) => (value << bits | value >>> (32 - bits)) >>> 0;

/** The client's reduced SHA-1 step over the eight key bytes, repeated to 20. */
function deriveKey(key: bigint): Buffer {
  const seed = Buffer.alloc(8);
  seed.writeBigUInt64LE(BigInt.asUintN(64, key));
  const out = Buffer.from(Array.from({ length: 20 }, (_, index) => seed[index % 8]!));
  const w0 = out.readUInt32LE(0);
  const w1 = out.readUInt32LE(4);
  const w2 = out.readUInt32LE(8);
  const w3 = out.readUInt32LE(12);
  const w4 = out.readUInt32LE(16);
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
  return Uint8Array.from(data, (byte) => {
    i = i + 1 & 255;
    j = j + state[i]! & 255;
    [state[i], state[j]] = [state[j]!, state[i]!];
    return byte ^ state[state[i]! + state[j]! & 255]!;
  });
}

/** Splits one language file into its records. */
export function textRecords(file: Buffer): readonly Buffer[] {
  const records: Buffer[] = [];
  for (let at = 0; at + RECORD_HEADER_BYTES <= file.length;) {
    const size = file.readUInt16LE(at);
    if (size < RECORD_HEADER_BYTES || at + size > file.length) throw new Error("invalid language record");
    records.push(file.subarray(at, at + size));
    at += size;
  }
  return records;
}

export function decodeTextRecord(record: Buffer, key: bigint): string {
  const base = record.readUInt16LE(2);
  const width = record[4]!;
  const payload = key === 0n ? record.subarray(RECORD_HEADER_BYTES) : rc4(deriveKey(key), record.subarray(RECORD_HEADER_BYTES));
  if (base === 0 && width === 16) return Buffer.from(payload).toString("utf16le").replace(/\0.*$/su, "");
  if (width < 1 || width > 16) throw new Error("invalid packed text width");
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
      text += value < 32 ? FREQUENT_CHARACTERS[value]! : String.fromCharCode(base - 32 + value);
    }
  }
  return text;
}

/** The text of one string id, or null when the player's game files do not have it. */
export type TextLookup = (id: number, key: bigint) => Promise<string | null>;

/** Null when a part of the text is missing, so half a name is never shown as a name. */
export async function decodeText(units: readonly number[], lookup: TextLookup): Promise<string | null> {
  let at = 0;
  let complete = true;
  const number = () => {
    let value = 0n;
    for (;;) {
      const unit = units[at++];
      if (unit === undefined) return value;
      value = BigInt.asUintN(64, value * 0x7f00n + BigInt((unit & 0x7fff) - 0x100));
      if ((unit & 0x8000) === 0) return value;
    }
  };
  const literal = () => {
    let text = "";
    while (at < units.length && units[at] !== 1) text += String.fromCharCode(units[at++]!);
    at += 1;
    return text;
  };
  const sequence = async (depth: number): Promise<string> => {
    if (depth > MAX_DEPTH) throw new Error("item text is nested too deeply");
    let text = "";
    while (at < units.length) {
      const unit = units[at]!;
      if (unit === 1) { at += 1; return text; }
      if (unit === 2) { at += 1; continue; }
      if (unit === 3) { at += 1; text += literal(); continue; }
      const id = Number(number());
      // A key follows only when the next unit is above every argument marker.
      const key = at < units.length && units[at]! > 0x10f ? number() : 0n;
      const found = await lookup(id, key);
      if (found === null) complete = false;
      let part = found ?? "";
      while (at < units.length && units[at]! >= 4) {
        const marker = units[at++]!;
        const [slot, value] = marker >= 0x10a && marker <= 0x10c ? [`%str${marker - 0x109}%`, await sequence(depth + 1)]
          : marker >= 0x107 && marker <= 0x109 ? [`%str${marker - 0x106}%`, literal()]
            : [`%num${marker - 0x100}%`, String(number())];
        const pieces = part.split(slot);
        if (part.length + (pieces.length - 1) * (value.length - slot.length) > MAX_TEXT_LENGTH) throw new Error("item text is too long");
        part = pieces.join(value);
      }
      text += part;
      if (text.length > MAX_TEXT_LENGTH) throw new Error("item text is too long");
    }
    return text;
  };
  const text = await sequence(0);
  return complete ? text : null;
}

/** Marks where a colour starts, by its place in `ITEM_TONES`; the game's text never uses these units. */
const TONE_START = 0xe001;
const TONE_END = "\ue000";
const TONES_BY_TAG: Readonly<Record<string, ItemTone>> = Object.freeze({
  Basic: "basic", Dull: "dull", Bonus: "bonus", Enhance: "enhance", Uncommon: "uncommon", Rare: "rare", Unique: "unique",
});

/** The readable text of an item's details, in parts of one colour each. */
export function colouredItemText(source: string): readonly ItemTextPart[] {
  const marked = plainItemText(source
    .replace(/<c=@Item(\w+)>/gu, (tag, name: string) => {
      const tone = Object.hasOwn(TONES_BY_TAG, name) ? TONES_BY_TAG[name] : undefined;
      return tone ? `<${String.fromCharCode(TONE_START + ITEM_TONES.indexOf(tone))}>` : tag;
    }).replaceAll("</c>", `<${TONE_END}>`));
  const parts: { tone: ItemTone; text: string }[] = [];
  let tone: ItemTone = "basic";
  for (const piece of marked.split(/([\ue000-\ue00f])/u)) {
    if (piece === "") continue;
    if (piece === TONE_END) { tone = "basic"; continue; }
    const started = ITEM_TONES[piece.charCodeAt(0) - TONE_START];
    if (started) { tone = started; continue; }
    const last = parts.at(-1);
    if (last?.tone === tone) last.text += piece;
    else parts.push({ tone, text: piece });
  }
  if (parts[0]) parts[0].text = parts[0].text.trimStart();
  const end = parts.at(-1);
  if (end) end.text = end.text.trimEnd();
  return parts.filter((part) => part.text !== "").map((part) => [part.tone, part.text] as const);
}

/**
 * Resolves the client's plural marks for one item and removes its colour and
 * layout tags. A tag that holds one of the colour marks above leaves the mark.
 */
export function plainItemText(source: string): string {
  return source
    // The words after this mark are always plural, as in "Attaches to: Inscribable Weapons".
    .replace(/\[plur\]([^\n<]*)/gu, (_, words: string) => words.replace(/\S+\[pl:"([^"]*)"\]/gu, "$1").replaceAll("[s]", "s"))
    .replace(/(\S+)\[pl:"[^"]*"\]/gu, "$1")
    .replace(/\b(\d+) ([^\n<[]*)\[s\]/gu, (_, count: string, word: string) => `${count} ${word}${count === "1" ? "" : "s"}`)
    .replaceAll("[s]", "")
    .replace(/^((?:<[^>]*>)*)\[u\]\d+ /u, "$1")
    .replace(/<brx?>|<p>/gu, "\n").replace(/<([\ue000-\ue00f])>/gu, "$1").replace(/<[^>]*>/gu, "")
    .replaceAll("[lbracket]", "[").replaceAll("[rbracket]", "]").replace(/\[(?:null|b|proper)\]/gu, "")
    .replaceAll("%%", "%").replace(/\n{3,}/gu, "\n\n").trim();
}
