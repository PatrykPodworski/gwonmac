/**
 * Turns the decoded texture of an inventory picture into the image the page
 * shows: the dye colours of that one item, and a bitmap that keeps the
 * transparent background. Skill icons are opaque and do not come through here.
 */
import type { DecodedIcon } from "./skill-catalogue.js";

/**
 * How each dye colours a red surface: the weights of its strongest and weakest
 * channel for red, green and blue, then a brightness that all three get. The
 * index is the game's dye number; 0 and 1 are not colours. Reduced from the
 * GWToolbox++ dye matrices, which were fitted to pictures of the client.
 */
const DYES: readonly (readonly [number, number, number, number, number, number, number] | null)[] = [
  null, null,
  [0.006, 0.69, 0.24, 0.464, 0.481, 0.195, -1.8], // Blue
  [0.04, 0.62, 0.507, 0.128, 0.088, 0.507, -2.5], // Green
  [0.377, 0.554, 0.083, 0.828, 0.455, 0.438, -1.6], // Purple
  [0.715, -0.011, -0.055, 0.716, -0.055, 0.731, -2], // Red
  [1.042, -0.374, 0.675, -0.114, -0.057, 0.575, -2.4], // Yellow
  [0.412, 0.353, 0.197, 0.52, 0.086, 0.626, -1.7], // Brown
  [0.818, 0.002, 0.338, 0.417, -0.175, 0.939, -2.1], // Orange
  [0.409, 0.744, 0.425, 0.68, 0.459, 0.601, -0.4], // Silver
  [0.158, 0.286, 0.126, 0.279, 0.115, 0.267, -5.8], // Black
  [0.354, 0.58, 0.295, 0.61, 0.273, 0.615, -1.7], // Gray
  [0.714, 0.416, 0.687, 0.378, 0.685, 0.276, 58.5], // White
  [1.835, -0.003, 0.084, 1.089, 0.385, 1.057, 36.8], // Pink
];
/**
 * The weights expect a red surface, so each pixel first loses its own hue and
 * keeps its strength. This share of the weakest channel matches the client's
 * pictures of brown, green and orange armor.
 */
const WEAK_CHANNEL = 0.6;

const BMP_HEADER_BYTES = 14 + 108;

/** Colours the masked part. `dyes` holds four dye numbers of four bits each. */
export function dyePicture(picture: DecodedIcon, mask: DecodedIcon, dyes: number): DecodedIcon {
  const applied = [0, 4, 8, 12].flatMap((shift) => DYES[dyes >>> shift & 0xf] ?? []);
  const count = applied.length / 7;
  if (count === 0 || mask.width !== picture.width || mask.height !== picture.height) return picture;
  const weight = (index: number) => {
    let sum = 0;
    for (let at = index; at < applied.length; at += 7) sum += applied[at]!;
    return sum / count;
  };
  // The decoder writes blue, green, red, alpha.
  const channels = [[weight(4), weight(5)], [weight(2), weight(3)], [weight(0), weight(1)]] as const;
  const brightness = weight(6);
  const pixels = Uint8Array.from(picture.pixels);
  for (let at = 0; at < pixels.length; at += 4) {
    const share = mask.pixels[at]! / 0xff;
    if (share === 0) continue;
    const strong = Math.max(pixels[at]!, pixels[at + 1]!, pixels[at + 2]!);
    const weak = Math.min(pixels[at]!, pixels[at + 1]!, pixels[at + 2]!) * WEAK_CHANNEL;
    channels.forEach(([strongWeight, weakWeight], channel) => {
      const dyed = strong * strongWeight + weak * weakWeight + brightness;
      pixels[at + channel] = Math.max(0, Math.min(0xff, pixels[at + channel]! * (1 - share) + dyed * share));
    });
  }
  return { ...picture, pixels };
}

/** A bitmap whose header names an alpha channel; browsers ignore it otherwise. */
export function pictureToBmp({ width, height, pixels }: DecodedIcon): Buffer {
  const bmp = Buffer.alloc(BMP_HEADER_BYTES + pixels.length);
  bmp.write("BM", 0, "ascii");
  bmp.writeUInt32LE(bmp.length, 2);
  bmp.writeUInt32LE(BMP_HEADER_BYTES, 10);
  bmp.writeUInt32LE(108, 14);
  bmp.writeInt32LE(width, 18);
  bmp.writeInt32LE(-height, 22); // Top row first, as decoded.
  bmp.writeUInt16LE(1, 26);
  bmp.writeUInt16LE(32, 28);
  bmp.writeUInt32LE(3, 30); // Channel masks follow.
  bmp.writeUInt32LE(pixels.length, 34);
  [0x00ff_0000, 0x0000_ff00, 0x0000_00ff, 0xff00_0000].forEach((mask, index) => bmp.writeUInt32LE(mask, 54 + index * 4));
  bmp.write("BGRs", 70, "ascii"); // sRGB
  bmp.set(pixels, BMP_HEADER_BYTES);
  return bmp;
}
