/** Checks the ground image size and outline against hand-computed values. */
import assert from "node:assert/strict";
import test from "node:test";
import { planMinimapGround } from "../../src/renderer/cartography-spike/minimap-ground.js";

/** Top left, top right, top, bottom left, bottom right, bottom. */
const SLOPE = [0, 1_000, 2_000, -1_000, 3_000, 0];

test("the image covers every trapezoid and keeps its slanted sides", () => {
  const plan = planMinimapGround(Float32Array.of(...SLOPE, 3_000, 4_000, 0, 3_000, 5_000, -2_000))!;
  assert.deepEqual([plan.left, plan.top, plan.unitsPerPixel, plan.width, plan.height], [-1_000, 2_000, 8, 750, 500]);
  assert.deepEqual(plan.outlines[0], [[125, 0], [250, 0], [500, 250], [0, 250]]);
});

test("a very large map gets a coarser image of at most 8 million pixels", () => {
  const plan = planMinimapGround(Float32Array.of(0, 100_000, 50_000, 0, 100_000, 0))!;
  assert.equal(plan.unitsPerPixel, 25);
  assert.deepEqual([plan.width, plan.height], [4_000, 2_000]);
});

test("missing or broken corners give no image", () => {
  assert.equal(planMinimapGround(new Float32Array()), null);
  assert.equal(planMinimapGround(Float32Array.of(0, 1, 2)), null);
  assert.equal(planMinimapGround(Float32Array.of(0, Number.NaN, 2, 0, 1, 0)), null);
  assert.equal(planMinimapGround(Float32Array.of(0, 0, 5, 0, 0, 5)), null);
});
