/** Checks minimap geometry against hand-computed screen positions. */
import assert from "node:assert/strict";
import test from "node:test";
import { projectMinimap } from "../../src/renderer/cartography-spike/minimap-scene.js";
import type { NearbyAgent } from "../../src/renderer/companion-agent-snapshot.js";

const agent = (value: Partial<NearbyAgent>): NearbyAgent =>
  ({ id: 1, x: 0, y: 0, side: "enemy", dead: false, player: false, ...value });
type Input = Parameters<typeof projectMinimap>[0];
/** 200 px wide with a 1,000 unit radius: 10 world units per pixel. */
const scene = (value: Partial<Input>) => projectMinimap({
  size: 200, range: 1_000, direction: { x: 0, y: 1 }, player: { x: 5_000, y: -3_000 },
  agents: [], targetId: null, objective: null, ranges: [], theme: "color", terrain: null, ...value,
})!;
const place = (value: Partial<Input>) =>
  scene(value).dots.map(({ x, y }) => [Math.round(x), Math.round(y)]);

test("north up puts an agent to the north above the player", () => {
  assert.deepEqual(place({ agents: [agent({ x: 5_000, y: -2_500 })] }), [[100, 50]]);
  assert.deepEqual(place({ agents: [agent({ x: 5_500, y: -3_000 })] }), [[150, 100]]);
});

test("facing east turns the map so east is up and north is left", () => {
  const direction = { x: 1, y: 0 };
  assert.deepEqual(place({ direction, agents: [agent({ x: 5_500, y: -3_000 })] }), [[100, 50]]);
  assert.deepEqual(place({ direction, agents: [agent({ x: 5_000, y: -2_500 })] }), [[50, 100]]);
});

test("an agent outside the range is not drawn", () => {
  const agents = [agent({ x: 5_999, y: -3_000 }), agent({ x: 6_001, y: -3_000 }), agent({ x: 5_800, y: -2_200 })];
  assert.deepEqual(place({ agents }), [[200, 100]]);
  assert.equal(place({ agents, range: 2_000 }).length, 3);
});

test("enemies draw last and the dead draw first as outlines", () => {
  const at = { x: 5_000, y: -3_000 };
  const { dots } = scene({ agents: [
    agent({ ...at }), agent({ ...at, dead: true }), agent({ ...at, side: "ally", player: true }), agent({ ...at, side: "npc" }),
  ] });
  assert.deepEqual(dots.map(({ color, hollow }) => [color, hollow]), [
    ["#9aa09b", true], ["#a9d8a0", false], ["#6db7ff", false], ["#ff4f45", false],
  ]);
});

test("terrain and agents share one position in both rotations", () => {
  // World origin is map (300, 400). World (5480, -3480) is map (357.083, 436.25).
  const terrain = { mapLeft: 350, mapTop: 430, mapUnitsPerPixel: 0.5, anchorX: 300, anchorY: 400 };
  const pixelX = (357.0833333 - 350) / 0.5;
  const pixelY = (436.25 - 430) / 0.5;
  for (const [direction, expected] of [
    [{ x: 0, y: 1 }, [148, 148]], [{ x: 1, y: 0 }, [148, 52]],
  ] as const) {
    const result = scene({ direction, terrain, agents: [agent({ x: 5_480, y: -3_480 })] });
    const t = result.terrain!;
    assert.deepEqual([
      Math.round(t.a * pixelX + t.c * pixelY + t.e), Math.round(t.b * pixelX + t.d * pixelY + t.f),
    ], expected);
    assert.deepEqual(result.dots.map(({ x, y }) => [Math.round(x), Math.round(y)]), [expected]);
  }
});

test("only the current target is marked", () => {
  const agents = [agent({ id: 4, x: 5_100, y: -3_000 }), agent({ id: 9, x: 5_200, y: -3_000 })];
  assert.deepEqual(scene({ agents, targetId: 9 }).dots.map(({ x, target }) => [x, target]), [[110, false], [120, true]]);
  assert.deepEqual(scene({ agents }).dots.map(({ target }) => target), [false, false]);
});

test("a near objective has its place and a far one points from the edge", () => {
  assert.deepEqual(scene({ objective: { x: 5_500, y: -3_000 } }).objective, { x: 150, y: 100, angle: null });
  const far = scene({ objective: { x: 5_000, y: -30_000 } }).objective!;
  assert.deepEqual([Math.round(far.x), Math.round(far.y), Math.round(Math.abs(far.angle!) * 100)], [100, 192, 314]);
  assert.equal(scene({}).objective, null);
});

test("the edge arrow matches a live Compass reading", () => {
  // 2026-12-29: the native arrow stood at (0.76, -0.65) from the Compass center.
  const { x, y } = projectMinimap({
    size: 200, range: 5_000, direction: { x: -0.75199, y: -0.65561 }, player: { x: 9_248, y: 12_379 },
    objective: { x: -23_172, y: 17_315 }, targetId: null, agents: [], ranges: [], theme: "color", terrain: null,
  })!.objective!;
  assert.deepEqual([Math.round((x - 100) / 0.92), Math.round((y - 100) / 0.92)], [76, -65]);
});

test("range rings scale with the minimap and leave when they no longer fit", () => {
  const ranges = [{ id: "earshot", opacity: 50 }, { id: "spirit", opacity: 100 }] as const;
  assert.deepEqual(scene({ ranges, range: 2_530 }).rings, [
    { radius: 40, color: "#E69F00", opacity: 0.5 }, { radius: 2_512 * 100 / 2_530, color: "#009E73", opacity: 1 },
  ]);
  assert.deepEqual(scene({ ranges, range: 2_000 }).rings.map(({ color }) => color), ["#E69F00"]);
});

test("invalid geometry draws nothing", () => {
  assert.equal(projectMinimap({ size: 200, range: 1_000, direction: { x: 0, y: 0 }, player: { x: 0, y: 0 }, agents: [], targetId: null, objective: null, ranges: [], theme: "color", terrain: null }), null);
  assert.equal(scene({}).dots.length, 0);
});
