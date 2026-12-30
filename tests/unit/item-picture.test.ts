/** Dye colours and transparency of an inventory picture, on invented pixels. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dyePicture, pictureToBmp } from "../../src/main/core/item-picture.ts";

/** Pixels are blue, green, red, alpha. */
const picture = (...pixels: readonly (readonly number[])[]) => ({ width: pixels.length, height: 1, pixels: Uint8Array.from(pixels.flat()) });
const PINK = 13;
const BLACK = 10;

describe("item pictures", () => {
  it("gives any original colour the dye's colour, only under the mask", () => {
    const green = [40, 160, 50, 200];
    const dyed = dyePicture(picture(green, green), picture([255, 255, 255, 255], [0, 0, 0, 255]), PINK).pixels;
    const [blue, middle, red, alpha] = dyed;
    assert.ok(red! > blue! && blue! > middle!, "pink, not green");
    assert.equal(alpha, 200);
    assert.deepEqual([...dyed.subarray(4)], green);
  });

  it("mixes several dyes and leaves an item without a colour alone", () => {
    const mask = picture([255, 255, 255, 255]);
    const base = picture([90, 120, 180, 255]);
    const red = (dyes: number) => dyePicture(base, mask, dyes).pixels[2]!;
    assert.ok(red(BLACK) < red(PINK << 4 | BLACK) && red(PINK << 4 | BLACK) < red(PINK));
    assert.equal(dyePicture(base, mask, 0), base);
    assert.equal(dyePicture(base, picture([255, 255, 255, 255], [255, 255, 255, 255]), PINK), base);
  });

  it("names the alpha channel in the bitmap", () => {
    const bmp = pictureToBmp(picture([1, 2, 3, 0]));
    assert.equal(bmp.readUInt32LE(14), 108);
    assert.equal(bmp.readUInt32LE(66), 0xff00_0000);
    assert.deepEqual([...bmp.subarray(bmp.readUInt32LE(10))], [1, 2, 3, 0]);
    assert.equal(bmp.length, bmp.readUInt32LE(2));
  });
});
