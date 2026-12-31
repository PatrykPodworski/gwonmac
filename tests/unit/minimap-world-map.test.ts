/** Checks how far the World Map covers the minimap. Times and numbers come from a live recording. */
import assert from "node:assert/strict";
import test from "node:test";
import { createWorldMapFade } from "../../src/renderer/cartography-spike/minimap-world-map.js";

const play = (fade: ReturnType<typeof createWorldMapFade>, steps: readonly (readonly [number, number, number, number])[]) =>
  steps.map(([now, sequence, visible, frameId]) => fade.update({ sequence, visible, frameId }, now));

test("the minimap is covered 200 ms after the first event, also when the game pauses, until the map starts to close", () => {
  assert.deepEqual(play(createWorldMapFade(), [
    [497_375, 6_382, 0, 124], [560_470, 6_382, 0, 124],
    [560_482, 6_510, 0, 574], [560_642, 6_510, 0, 574], [560_753, 6_648, 0, 574], [560_763, 6_657, 1, 574], [561_503, 6_918, 1, 574],
    [561_524, 6_928, 0, 574], [561_532, 6_932, 0, 574], [561_823, 7_102, 0, 574], [562_600, 7_102, 0, 574],
    [562_691, 7_241, 0, 663],
  ]), [0, 0, 0, 0.8, 1, 1, 1, 0, 0, 0, 0, 0]);
});

test("a map that closes before it is complete does not hide the minimap for long", () => {
  assert.deepEqual(play(createWorldMapFade(), [
    [0, 10, 0, 5], [100, 20, 0, 6], [400, 90, 0, 6], [599, 95, 0, 6], [600, 95, 0, 6], [5_000, 95, 0, 6],
  ]), [0, 0, 1, 1, 0, 0]);
});

test("missing values count as closed", () => {
  const fade = createWorldMapFade();
  assert.equal(fade.update({ sequence: null, visible: null, frameId: null }, 0), 0);
  assert.deepEqual(play(fade, [[10, 5, 0, 3], [20, 9, 0, 4], [120, 9, 0, 4]]), [0, 0, 0.5]);
});

test("a map that is already open covers the minimap at once", () => {
  assert.deepEqual(play(createWorldMapFade(), [[0, 10, 1, 5], [10, 12, 0, 5]]), [1, 0]);
});

test("a map that opens again with the same window number covers the minimap from its first event", () => {
  assert.deepEqual(play(createWorldMapFade(), [
    [0, 10, 0, 207], [100, 11, 0, 207], [200, 15, 0, 207], [300, 90, 0, 207], [380, 95, 1, 207], [2_000, 200, 1, 207],
    [2_010, 201, 0, 207], [2_100, 230, 0, 207], [2_310, 260, 0, 207], [9_000, 260, 0, 207],
    [9_010, 261, 0, 207], [9_110, 262, 0, 207], [9_210, 262, 0, 207], [9_290, 300, 1, 207],
  ]), [0, 0, 0.5, 1, 1, 1, 0, 0, 0, 0, 0, 0.5, 1, 1]);
});

test("the last events of a map that was closed during its fade do not cover the minimap again", () => {
  assert.deepEqual(play(createWorldMapFade(), [
    [0, 10, 0, 207], [100, 11, 0, 207], [599, 60, 0, 207], [600, 61, 0, 207], [700, 62, 0, 207], [1_050, 63, 0, 207], [3_000, 63, 0, 207],
    [3_010, 64, 0, 207], [3_110, 65, 0, 207],
  ]), [0, 0, 1, 0, 0, 0, 0, 0, 0.5]);
});
