/** Checks when the minimap counts the World Map as open. Times and numbers come from a live recording. */
import assert from "node:assert/strict";
import test from "node:test";
import { createWorldMapFade } from "../../src/renderer/cartography-spike/minimap-world-map.js";

const play = (fade: ReturnType<typeof createWorldMapFade>, steps: readonly (readonly [number, number, number, number])[]) =>
  steps.map(([now, sequence, visible, frameId]) => fade.update({ sequence, visible, frameId }, now));

test("the World Map counts as open from its first event until it starts to close", () => {
  assert.deepEqual(play(createWorldMapFade(), [
    [497_375, 6_382, 0, 124], [560_470, 6_382, 0, 124],
    [560_482, 6_510, 0, 574], [560_753, 6_648, 0, 574], [560_763, 6_657, 1, 574], [561_503, 6_918, 1, 574],
    [561_524, 6_928, 0, 574], [561_532, 6_932, 0, 574], [561_823, 7_102, 0, 574], [562_600, 7_102, 0, 574],
    [562_691, 7_241, 0, 663],
  ]), [false, false, true, true, true, true, false, false, false, false, true]);
});

test("a map that closes before it is complete does not hide the minimap for long", () => {
  assert.deepEqual(play(createWorldMapFade(), [
    [0, 10, 0, 5], [100, 20, 0, 6], [400, 90, 0, 6], [599, 95, 0, 6], [600, 95, 0, 6], [5_000, 95, 0, 6],
  ]), [false, true, true, true, false, false]);
});

test("missing values count as closed", () => {
  const fade = createWorldMapFade();
  assert.equal(fade.update({ sequence: null, visible: null, frameId: null }, 0), false);
  assert.deepEqual(play(fade, [[10, 5, 0, 3], [20, 9, 0, 4]]), [false, true]);
});
