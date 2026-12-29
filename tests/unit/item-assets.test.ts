/** The armor table and the chunks of a model file, from invented bytes. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GameFileError, createTextLookup, itemRarity, modelFileChunk, parseArmorTable, readableText } from "../../src/main/core/item-assets.ts";

const u32 = (...values: number[]) => {
  const bytes = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => bytes.writeUInt32LE(value, index * 4));
  return bytes;
};

describe("item assets", () => {
  it("reads one file number for each flag of an armor row", () => {
    // One group of 220 lists; the first holds two numbers that the rows do not use.
    const lists = Buffer.concat([Buffer.from([1]), Buffer.from([2, 0, 7, 0, 8, 0]), Buffer.alloc(219 * 2)]);
    const rows = parseArmorTable(Buffer.concat([lists, u32(1 << 0 | 1 << 5, 500, 600), u32(1 << 10 | 1 << 12, 700), u32(0)]));
    assert.deepEqual(rows.map((row) => [row[0], row[5], row[10]]), [[500, 600, 0], [0, 0, 700], [0, 0, 0]]);
    assert.throws(() => parseArmorTable(Buffer.concat([lists, u32(1)])));
  });

  it("finds a chunk and refuses a length past the end", () => {
    const file = Buffer.concat([Buffer.from("ffna\u0002", "latin1"), u32(0xfa0, 4, 1), u32(0xfa3, 4, 42)]);
    assert.deepEqual(modelFileChunk(file, 0xfa3), u32(42));
    assert.equal(modelFileChunk(file, 0xfaa), null);
    assert.equal(modelFileChunk(Buffer.from("ATEXDXT3"), 0xfa3), null);
    assert.equal(modelFileChunk(Buffer.concat([Buffer.from("ffna\u0002", "latin1"), u32(0xfa3, 900, 1)]), 0xfa3), null);
  });

  it("reads the rarity from the name's colour only", () => {
    assert.equal(itemRarity("<c=@ItemRare>Sword</c>"), "rare");
    assert.equal(itemRarity("<c=@ItemconstructorX>Sword</c>"), null);
    assert.equal(itemRarity("Sword"), null);
  });

  it("tells a text that is missing from a file that failed to load, and reads that file again", async () => {
    const payload = Buffer.from("Sword", "utf16le");
    const file = Buffer.concat([Buffer.from([payload.length + 6, 0, 0, 0, 16, 0]), payload]);
    let offline = true;
    let reads = 0;
    const lookup = createTextLookup([1], async () => { reads += 1; if (offline) throw new Error("offline"); return file; });
    await assert.rejects(readableText([0x100], lookup), GameFileError);
    offline = false;
    assert.equal(await readableText([0x100], lookup), "Sword");
    assert.equal(await readableText([0x101], lookup), null);
    assert.equal(reads, 2);
    // Malformed text belongs to one item and never stops the others.
    assert.equal(await readableText(Array.from({ length: 200 }, (_, index) => index % 2 === 0 ? 0x100 : 0x10a), async () => "%str1%"), null);
  });
});
