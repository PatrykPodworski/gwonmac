/** Item text: argument trees, packed records and the client's markup, from invented data. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clientPacksTextAsExpected, colouredItemText, decodeText, decodeTextRecord, plainItemText, textRecords } from "../../src/main/core/item-text.ts";

const id = (value: number) => 0x100 + value;
const lookupIn = (strings: Readonly<Record<number, string>>) => async (at: number) => strings[at] ?? null;

function record(text: string): Buffer {
  const payload = Buffer.from(text, "utf16le");
  const header = Buffer.from([0, 0, 0, 0, 16, 0]);
  header.writeUInt16LE(payload.length + 6);
  return Buffer.concat([header, payload]);
}

describe("item text", () => {
  it("fills numbers, literals and nested strings into their places", async () => {
    // "%str1%" takes string 2 up to its end mark (1); marker 0x101 carries a number, 0x108 a literal.
    const units = [id(1), 0x10a, id(2), 0x101, id(30), 1, 0x108, ..."Bo".split("").map((letter) => letter.charCodeAt(0)), 1];
    assert.equal(await decodeText(units, lookupIn({ 1: "%str1% of %str2%", 2: "Health +%num1%" })), "Health +30 of Bo");
  });

  it("is null when a part is missing, and keeps dollar signs as text", async () => {
    assert.equal(await decodeText([id(1), 0x10a, id(9), 1], lookupIn({ 1: "%str1% Axe" })), null);
    assert.equal(await decodeText([id(1), 0x107, 0x24, 0x26, 1], lookupIn({ 1: "[%str1%]" })), "[$&]");
    assert.equal(await decodeText([], lookupIn({})), "");
  });

  it("stops at nesting no item has", async () => {
    await assert.rejects(decodeText(Array.from({ length: 200 }, (_, index) => index % 2 === 0 ? id(1) : 0x10a), lookupIn({ 1: "%str1%" })), /deeply/u);
  });

  it("stops at text that doubles with each argument", async () => {
    const doubling = Array.from({ length: 40 }, () => [0x107, ..."%str1%%str1%"].map((unit) => typeof unit === "string" ? unit.charCodeAt(0) : unit).concat(1)).flat();
    await assert.rejects(decodeText([id(1), ...doubling], lookupIn({ 1: "%str1%" })), /too long/u);
  });

  it("reads plain and packed records", () => {
    const [first, second] = textRecords(Buffer.concat([record("Sword"), record("Axe")]));
    assert.deepEqual([decodeTextRecord(first!, 0n), decodeTextRecord(second!, 0n)], ["Sword", "Axe"]);
    // Base 0x41 and 6 bits: values from 32 count up from "A"; smaller ones are the frequent characters.
    const values = [32, 33, 8, 0];
    const bits = values.reduce((sum, value, index) => sum + value * 2 ** (index * 6), 0);
    const packed = Buffer.from([9, 0, 0x41, 0, 6, 0, bits & 255, bits >>> 8 & 255, bits >>> 16 & 255]);
    assert.equal(decodeTextRecord(packed, 0n), "ABs");
    assert.throws(() => textRecords(Buffer.from([200, 0, 0, 0, 16, 0])));
    assert.throws(() => decodeTextRecord(Buffer.from([7, 0, 1, 0, 0, 0, 1]), 0n));
  });

  it("resolves plural marks and removes tags", () => {
    assert.equal(plainItemText("<c=@ItemRare>[u]250 Iron Ingots</c>"), "Iron Ingots");
    assert.equal(plainItemText("Bone[s]"), "Bone");
    assert.equal(plainItemText("[proper]Droknar's Reaper"), "Droknar's Reaper");
    assert.equal(plainItemText("Attaches to: Inscribable [plur]Weapon[s]<brx>Use it."), "Attaches to: Inscribable Weapons\nUse it.");
    assert.equal(plainItemText('Staff[pl:"Staves"] and [plur]Staff[pl:"Staves"]'), "Staff and Staves");
    assert.equal(plainItemText("Vial of Dye [lbracket]Blue[rbracket] 5%%"), "Vial of Dye [Blue] 5%");
  });

  it("keeps the colours of an item's details", () => {
    assert.deepEqual(colouredItemText("<c=@ItemBasic>Fire Dmg: 11-22</c><c=@ItemDull> (Requires 10 Fire Magic)</c>\n[b]<c=@ItemRare>Damage +15%%</c>\n[b]Plain <c=#FFFFFF>white</c>"), [
      ["basic", "Fire Dmg: 11-22"], ["dull", " (Requires 10 Fire Magic)"], ["basic", "\n"], ["rare", "Damage +15%"], ["basic", "\nPlain white"],
    ]);
    assert.deepEqual(colouredItemText(""), []);
  });

  it("notices a client that packs its text in another way", () => {
    assert.equal(clientPacksTextAsExpected(Buffer.alloc(200)), false);
  });
});
