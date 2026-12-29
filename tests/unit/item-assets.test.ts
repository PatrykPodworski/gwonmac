/** The armor table and the chunks of a model file, from invented bytes. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { itemRarity, modelFileChunk, parseArmorTable } from "../../src/main/core/item-assets.ts";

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
});
