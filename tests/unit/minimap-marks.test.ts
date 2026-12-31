/** Checks how long pings and drawings stay on the minimap. */
import assert from "node:assert/strict";
import test from "node:test";
import { createCompassMarks } from "../../src/renderer/cartography-spike/minimap-marks.js";
import type { CompassMark } from "../../src/renderer/companion-agent-snapshot.js";

const mark = (id: number, session: number, points: readonly (readonly [number, number])[], player: number | null = 7): CompassMark =>
  ({ id, player, session, points: points.map(([x, y]) => ({ x, y })) });
/** The minimap opens at time zero with one old mark, which it does not show. */
function start() {
  const old = mark(1, 9, [[5, 5]]);
  const marks = createCompassMarks();
  assert.deepEqual(marks.update(81, [old], 0), { pings: [], strokes: [] });
  return { marks, show: (now: number, ...added: CompassMark[]) => marks.update(81, [old, ...added], now) };
}

test("one point is a ping for three seconds, and the game gives its own color", () => {
  const { show } = start();
  const added = [mark(2, 1, [[100, 200]]), mark(3, 0xff00_8800 | 0, [[1, 2]], null)];
  show(1_000, ...added);
  assert.deepEqual(show(1_400, ...added).pings, [
    { x: 100, y: 200, color: "#ff0000", ageMs: 400 }, { x: 1, y: 2, color: "#008800", ageMs: 400 },
  ]);
  assert.deepEqual(show(4_000, ...added), { pings: [], strokes: [] });
});

test("a drawing continues from its last point in the same session, then fades", () => {
  const { show } = start();
  const first = mark(2, 1, [[0, 0], [10, 0]]);
  const next = mark(3, 1, [[20, 0]]);
  show(1_000, first);
  const path = (now: number, ...added: CompassMark[]) =>
    show(now, ...added).strokes.map(({ from, to, opacity }) => [from.x, to.x, opacity]);
  assert.deepEqual(path(2_000, first, next), [[0, 10, 1], [10, 20, 1]]);
  assert.deepEqual(path(5_000, first, next), [[0, 10, 0.5], [10, 20, 1]]);
  assert.deepEqual(path(6_000, first, next), [[10, 20, 0.5]]);
  // Another session starts at its own first point.
  assert.deepEqual(path(6_500, first, next, mark(4, 2, [[90, 0], [95, 0]])).at(-1), [90, 95, 1]);
});

test("another map or a hidden minimap clears the marks", () => {
  const { marks, show } = start();
  const ping = mark(2, 1, [[1, 1]]);
  assert.equal(show(10, ping).pings.length, 1);
  assert.deepEqual(marks.update(82, [ping], 20).pings, []);
  assert.equal(marks.update(82, [ping, mark(3, 1, [[1, 1]])], 30).pings.length, 1);
  assert.deepEqual(marks.update(null, [], 40).pings, []);
  assert.deepEqual(marks.update(82, [ping, mark(3, 1, [[1, 1]])], 50).pings, []);
});
