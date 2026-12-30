/** Checks routes over small hand-drawn grounds. */
import assert from "node:assert/strict";
import test from "node:test";
import { createQuestRoute, findGroundRoute } from "../../src/renderer/cartography-spike/minimap-route.js";

/** A rectangle as top left, top right, top, bottom left, bottom right, bottom. */
const box = (left: number, right: number, bottom: number, top: number) => [left, right, top, left, right, bottom];
const both = (...pairs: readonly (readonly [number, number])[]) =>
  Uint16Array.from(pairs.flatMap(([a, b]) => [a, b, b, a]));
/** A U: up the left arm, along the top, down the right arm. */
const U = {
  corners: Float32Array.from([...box(0, 100, 0, 1_000), ...box(0, 1_000, 1_000, 1_100), ...box(900, 1_000, 0, 1_000)]),
  links: both([0, 1], [1, 2]), start: 0,
};
const rounded = (route: ReturnType<typeof findGroundRoute>) => route?.map(({ x, y }) => [Math.round(x), Math.round(y)]);

test("a route bends only at the inner corners of the ground", () => {
  assert.deepEqual(rounded(findGroundRoute(U, { x: 50, y: 0 }, { x: 950, y: 0 })), [[50, 0], [100, 1_000], [900, 1_000], [950, 0]]);
});

test("open ground gives one straight line through many pieces", () => {
  const corners = Float32Array.from([0, 1, 2, 3].flatMap((row) => box(0, 1_000, row * 100, row * 100 + 100)));
  const ground = { corners, links: both([0, 1], [1, 2], [2, 3]), start: 0 };
  assert.deepEqual(rounded(findGroundRoute(ground, { x: 100, y: 10 }, { x: 800, y: 390 })), [[100, 10], [800, 390]]);
});

test("two levels at one place join only where the game links them", () => {
  // A bridge crosses above the lower path; its ramp is at the far west.
  const corners = Float32Array.from([...box(0, 1_000, 0, 100), ...box(0, 50, 100, 200), ...box(0, 50, 200, 300), ...box(0, 1_000, 0, 100)]);
  const lower = { corners, links: both([0, 1]), start: 0 };
  assert.deepEqual(rounded(findGroundRoute(lower, { x: 900, y: 50 }, { x: 500, y: 50 })), [[900, 50], [500, 50]]);
  const onBridge = { corners, links: both([1, 0]), start: 3 };
  assert.equal(findGroundRoute(onBridge, { x: 900, y: 50 }, { x: 25, y: 150 }), null);
});

test("a sloped side joins two pieces along the part they share", () => {
  const corners = Float32Array.from([0, 500, 1_000, 0, 1_500, 0, 500, 2_000, 1_000, 1_500, 2_000, 0]);
  const route = findGroundRoute({ corners, links: both([0, 1]), start: 0 }, { x: 10, y: 500 }, { x: 1_900, y: 500 });
  assert.deepEqual(rounded(route), [[10, 500], [1_900, 500]]);
});

test("the piece under the player counts, not an older start of the game", () => {
  const goal = { x: 950, y: 0 };
  assert.deepEqual(rounded(findGroundRoute(U, { x: 950, y: 500 }, goal)), [[950, 500], [950, 0]]);
  assert.deepEqual(rounded(findGroundRoute({ ...U, start: null }, { x: 950, y: 500 }, goal)), [[950, 500], [950, 0]]);
});

test("a link between pieces that do not touch is no shortcut", () => {
  // The game links every piece on one side of a doorway to every piece on the other side.
  const ground = { ...U, links: both([0, 1], [1, 2], [0, 2]) };
  assert.deepEqual(rounded(findGroundRoute(ground, { x: 50, y: 0 }, { x: 950, y: 0 })), [[50, 0], [100, 1_000], [900, 1_000], [950, 0]]);
});

test("the player keeps the level when two levels overlap", () => {
  // From the first piece the player walks onto the upper level, 1. The lower level, 2, is nearer to the goal.
  const corners = Float32Array.from([...box(0, 1_000, 0, 100), ...box(1_000, 2_000, 0, 100), ...box(1_000, 2_000, 0, 100),
    ...box(2_000, 2_100, -900, 100), ...box(1_900, 2_000, -900, 0)]);
  const ground = { corners, links: both([0, 1], [1, 3], [3, 4], [4, 2]), start: null };
  const route = createQuestRoute();
  const goal = { x: 1_950, y: -800 };
  route.update(ground, { x: 900, y: 50 }, goal);
  assert.deepEqual(rounded(route.update(ground, { x: 1_100, y: 50 }, goal)), [[1_100, 50], [2_000, 0], [1_950, -800]]);
});

test("a goal just off the ground ends at the nearest ground, a far one has no route", () => {
  assert.deepEqual(rounded(findGroundRoute(U, { x: 50, y: 0 }, { x: 50, y: -300 })), [[50, 0], [50, 0]]);
  assert.equal(findGroundRoute(U, { x: 50, y: 0 }, { x: 50, y: -9_000 }), null);
});

test("the route follows the player and drops passed corners", () => {
  const route = createQuestRoute();
  const goal = { x: 950, y: 0 };
  assert.deepEqual(rounded(route.update(U, { x: 50, y: 0 }, goal)), [[50, 0], [100, 1_000], [900, 1_000], [950, 0]]);
  assert.deepEqual(rounded(route.update(U, { x: 60, y: 900 }, goal)), [[60, 900], [100, 1_000], [900, 1_000], [950, 0]]);
  assert.deepEqual(rounded(route.update(U, { x: 300, y: 1_050 }, goal)), [[300, 1_050], [900, 1_000], [950, 0]]);
  assert.deepEqual(rounded(route.update({ ...U, start: 2 }, { x: 990, y: 600 }, goal)), [[990, 600], [950, 0]]);
  assert.equal(route.update(U, { x: 50, y: 0 }, null), null);
});

test("a gate that opens gives a new route at once", () => {
  const route = createQuestRoute();
  const shut = { ...U, links: both([0, 1]) };
  assert.equal(route.update(shut, { x: 50, y: 0 }, { x: 950, y: -1_400 }), null);
  assert.deepEqual(rounded(route.update(U, { x: 50, y: 0 }, { x: 950, y: -1_400 })), [[50, 0], [100, 1_000], [900, 1_000], [950, 0]]);
});

test("a large map is measured over several frames", () => {
  const rows = 600;
  const corners = Float32Array.from(Array.from({ length: rows }, (_, row) => box(0, 1_000, row * 100, row * 100 + 100)).flat());
  const ground = { corners, links: both(...Array.from({ length: rows - 1 }, (_, row) => [row, row + 1] as const)), start: 0 };
  let now = 0;
  const route = createQuestRoute(() => { now += 3; return now; });
  const update = () => rounded(route.update(ground, { x: 100, y: 10 }, { x: 800, y: 59_990 })) ?? null;
  assert.equal(update(), null);
  for (let frame = 0; frame < 30; frame += 1) update();
  assert.deepEqual(update(), [[100, 10], [800, 59_990]]);
});
