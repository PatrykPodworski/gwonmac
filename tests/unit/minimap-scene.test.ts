/** Checks minimap geometry against hand-computed screen positions. */
import assert from "node:assert/strict";
import test from "node:test";
import { characterAt, panAfterDrag, projectMinimap, returnPan } from "../../src/renderer/cartography-spike/minimap-scene.js";
import type { NearbyAgent } from "../../src/renderer/companion-agent-snapshot.js";

const agent = (value: Partial<NearbyAgent>): NearbyAgent =>
  ({ id: 1, x: 0, y: 0, facing: { x: 1, y: 0 }, kind: "enemy", dead: false, player: false,
    boss: false, quest: false, hurt: false, spirit: null, profession: null, model: 0, ...value });
const player = { x: 5_000, y: -3_000, facing: { x: 0, y: 1 }, dead: false };
type Input = Parameters<typeof projectMinimap>[0];
/** 200 px wide with a 1,000 unit radius: 10 world units per pixel. */
const scene = (value: Partial<Input>) => projectMinimap({
  size: 200, range: 1_000, direction: { x: 0, y: 1 }, player,
  pan: { x: 0, y: 0 }, agents: [], targetId: null, objective: null, route: null, quests: [], ranges: [], theme: "color", ground: null, shape: "circle", letters: false, markSize: 100, escape: false, returnPlace: null, marks: { pings: [], strokes: [] }, ...value,
})!;
/** The last dot is always the player. */
const dotsOf = (value: Partial<Input>) => scene(value).dots.slice(0, -1);
const place = (value: Partial<Input>) =>
  dotsOf(value).map(({ x, y }) => [Math.round(x), Math.round(y)]);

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

test("each kind has its GWToolbox++ color and layer, and players cover enemies", () => {
  const at = { x: 5_000, y: -3_000 };
  const dots = dotsOf({ agents: [
    agent({ ...at, kind: "ally", player: true }), agent(at), agent({ ...at, hurt: true }), agent({ ...at, kind: "ally" }),
    agent({ ...at, kind: "npc" }), agent({ ...at, kind: "item" }), agent({ ...at, kind: "gadget" }),
    agent({ ...at, dead: true, hurt: true }), agent({ ...at, kind: "ally", player: true, dead: true }),
  ] });
  assert.deepEqual(dots.map(({ color, shape }) => [color, shape]), [
    ["#320000", "tear"], ["#00640064", "tear"], ["#0000c8", "square"], ["#0000f0", "square"], ["#99ff99", "tear"],
    ["#00b300", "tear"], ["#f00000", "tear"], ["#a00000", "tear"], ["#00b300", "tear"],
  ]);
});

test("a boss is larger, a quest giver is a star, and both shrink with the zoom to a limit", () => {
  const agents = [agent({ x: 5_100, y: -3_000 }), agent({ x: 5_200, y: -3_000, boss: true }),
    agent({ x: 5_300, y: -3_000, kind: "npc", quest: true }), agent({ x: 5_400, y: -3_000, kind: "item" })];
  const looks = (range: number) => dotsOf({ agents, range }).sort((left, right) => left.x - right.x)
    .map(({ radius, shape }) => [radius, shape]);
  assert.deepEqual(looks(1_000), [[10, "tear"], [12.5, "tear"], [10, "star"], [2.5, "square"]]);
  assert.deepEqual(looks(25_000), [[5, "tear"], [6.25, "tear"], [5, "star"], [1.5, "square"]]);
});

test("an agent and the player look the right way after the map turns", () => {
  const looks = (direction: Input["direction"]) => scene({ direction, agents: [agent({ x: 5_100, y: -3_000 })] })
    .dots.map(({ angle, color }) => [Math.round(angle * 180 / Math.PI) + 0, color]);
  // The agent looks east and the player looks north. Zero is right and -90 is up.
  assert.deepEqual(looks({ x: 0, y: 1 }), [[0, "#f00000"], [-90, "#ff8000"]]);
  const turned = looks({ x: 1, y: 0 });
  assert.deepEqual([turned[0]![0], Math.abs(turned[1]![0] as number)], [-90, 180]);
});

test("the north marker sits on the edge to the north", () => {
  const north = (direction: Input["direction"]) => {
    const { x, y, angle } = scene({ direction }).north;
    return [x, y, angle * 180 / Math.PI].map((value) => Math.round(value) + 0);
  };
  assert.deepEqual(north({ x: 0, y: 1 }), [100, 0, 0]);
  assert.deepEqual(north({ x: 1, y: 0 }), [0, 100, -90]);
});

test("a living area spirit shows its area even from outside the range", () => {
  const spirit = agent({ x: 7_000, y: -3_000, spirit: "winnowing" });
  assert.deepEqual(scene({ agents: [spirit, agent({ ...spirit, dead: true }), agent({})] }).areas,
    [{ x: 300, y: 100, radius: 350, color: "#00ffff" }]);
});

test("the Compass edge shows at far zoom and a dead ally target shows who may notice", () => {
  const fallen = agent({ id: 8, x: 5_500, y: -3_000, kind: "ally", dead: true });
  assert.deepEqual(scene({ range: 10_000 }).rings, [{ x: 100, y: 100, radius: 50, color: "#666611", opacity: 1 }]);
  assert.deepEqual(scene({ agents: [fallen], targetId: 8 }).rings,
    [{ x: 150, y: 100, radius: 101.2, color: "#d6d6d6", opacity: 0.4 }]);
  assert.deepEqual(scene({ agents: [{ ...fallen, dead: false }], targetId: 8 }).rings, []);
});

test("the ground and agents share one position in both rotations", () => {
  // Pixel (70, 60) of a ground image that starts at (4780, -2880) is (5480, -3480).
  const ground = { left: 4_780, top: -2_880, unitsPerPixel: 10 };
  for (const [direction, expected] of [
    [{ x: 0, y: 1 }, [148, 148]], [{ x: 1, y: 0 }, [148, 52]],
  ] as const) {
    const result = scene({ direction, ground, agents: [agent({ x: 5_480, y: -3_480 })] });
    const t = result.ground!;
    assert.deepEqual([Math.round(t.a * 70 + t.c * 60 + t.e), Math.round(t.b * 70 + t.d * 60 + t.f)], expected);
    const { x, y } = result.dots[0]!;
    assert.deepEqual([Math.round(x), Math.round(y)], expected);
  }
});

test("only the current target is marked", () => {
  const agents = [agent({ id: 4, x: 5_100, y: -3_000 }), agent({ id: 9, x: 5_200, y: -3_000 })];
  assert.deepEqual(dotsOf({ agents, targetId: 9 }).map(({ x, target }) => [x, target]), [[110, false], [120, true]]);
  assert.deepEqual(dotsOf({ agents }).map(({ target }) => target), [false, false]);
});

test("the route turns and scales with the map", () => {
  const route = [{ x: 0, y: 0 }, { x: 0, y: 500 }, { x: 500, y: 500 }];
  assert.deepEqual(scene({ route, player: { ...player, x: 0, y: 0 } }).route.map(({ x, y }) => [x, y]), [[100, 100], [100, 50], [150, 50]]);
  assert.deepEqual(scene({ route, player: { ...player, x: 0, y: 0 }, direction: { x: 1, y: 0 } }).route.map(({ x, y }) => [Math.round(x), Math.round(y)]), [[100, 100], [50, 100], [50, 50]]);
  assert.deepEqual(scene({}).route, []);
});

test("a near objective has its place and a far one points from the edge", () => {
  assert.deepEqual(scene({ objective: { x: 5_500, y: -3_000 } }).objective, { x: 150, y: 100, angle: null });
  const far = scene({ objective: { x: 5_000, y: -30_000 } }).objective!;
  assert.deepEqual([Math.round(far.x), Math.round(far.y), Math.round(Math.abs(far.angle!) * 100)], [100, 195, 314]);
  assert.equal(scene({}).objective, null);
});

test("the edge arrow matches a live Compass reading", () => {
  // 2026-12-29: the native arrow stood at (0.76, -0.65) from the Compass center.
  const { x, y } = projectMinimap({
    size: 200, range: 5_000, direction: { x: -0.75199, y: -0.65561 }, player: { ...player, x: 9_248, y: 12_379 },
    pan: { x: 0, y: 0 }, objective: { x: -23_172, y: 17_315 }, targetId: null, route: null, quests: [], agents: [], ranges: [], theme: "color", ground: null, shape: "circle", letters: false, markSize: 100, escape: false, returnPlace: null, marks: { pings: [], strokes: [] },
  })!.objective!;
  assert.deepEqual([Math.round((x - 100) / 0.95), Math.round((y - 100) / 0.95)], [76, -65]);
});

test("range rings scale with the minimap and leave when they no longer fit", () => {
  const ranges = [{ id: "earshot", opacity: 50 }, { id: "spirit", opacity: 100 }] as const;
  assert.deepEqual(scene({ ranges, range: 2_530 }).rings, [
    { x: 100, y: 100, radius: 40, color: "#E69F00", opacity: 0.5 },
    { x: 100, y: 100, radius: 2_512 * 100 / 2_530, color: "#009E73", opacity: 1 },
  ]);
  assert.deepEqual(scene({ ranges, range: 2_000 }).rings.map(({ color }) => color), ["#E69F00"]);
});

test("invalid geometry draws nothing", () => {
  assert.equal(projectMinimap({ size: 200, range: 1_000, direction: { x: 0, y: 0 }, player, pan: { x: 0, y: 0 }, agents: [], targetId: null, objective: null, route: null, quests: [], ranges: [], theme: "color", ground: null, shape: "circle", letters: false, markSize: 100, escape: false, returnPlace: null, marks: { pings: [], strokes: [] } }), null);
  assert.deepEqual(dotsOf({}), []);
});

test("a panned minimap moves the player, their rings and the agents together", () => {
  const panned = scene({ pan: { x: 500, y: 0 }, range: 1_000, ranges: [{ id: "earshot", opacity: 100 }],
    agents: [agent({ x: 5_500, y: -3_000 })] });
  assert.deepEqual(panned.dots.map(({ x, y }) => [x, y]), [[100, 100], [50, 100]]);
  assert.deepEqual(scene({ pan: { x: 500, y: 0 }, range: 2_000, ranges: [{ id: "earshot", opacity: 100 }] })
    .rings.map(({ x, y }) => [x, y]), [[75, 100]]);
  assert.deepEqual([panned.cross, scene({}).cross], [15, null]);
});

test("a drag keeps the grabbed place under the pointer in both rotations", () => {
  const drag = (direction: Input["direction"]) => {
    const { x, y } = panAfterDrag({ x: 10, y: 20 }, { direction, unitsPerPixel: 10, right: 30, down: 5 });
    return [Math.round(x), Math.round(y)];
  };
  assert.deepEqual(drag({ x: 0, y: 1 }), [-290, 70]);
  assert.deepEqual(drag({ x: 1, y: 0 }), [60, 320]);
});

test("a place on the screen gives the nearest character within 600 units", () => {
  const view = { direction: { x: 1, y: 0 }, unitsPerPixel: 10, right: 0, down: -50, player, pan: { x: 0, y: 100 } };
  // East is up, so 50 pixels up is 500 units east; the view is 100 units north of the player.
  const far = agent({ id: 4, x: 5_500, y: -2_301 });
  assert.equal(characterAt(view, [far]), 4);
  assert.equal(characterAt(view, [far, agent({ id: 5, x: 5_600, y: -2_900 }),
    agent({ id: 6, x: 5_500, y: -2_900, kind: "item" })]), 5);
  assert.equal(characterAt(view, [agent({ x: 5_500, y: -2_300 })]), null);
});

test("a drawing follows the ground, and a far ping stays at the edge with a growing ring", () => {
  const { lines, pings } = scene({ marks: {
    strokes: [{ from: { x: 5_000, y: -3_000 }, to: { x: 5_500, y: -3_000 }, opacity: 0.5 }],
    pings: [{ x: 9_000, y: -3_000, ageMs: 250, color: "#ff0000" }, { x: 5_000, y: -3_000, ageMs: 1_250, color: "#00ff00" }],
  } });
  assert.deepEqual(lines, [{ x1: 100, y1: 100, x2: 150, y2: 100, color: "#ffffff", opacity: 0.5 }]);
  assert.deepEqual(pings.map(({ x, y, reach, wave, color }) => [x, y, reach, wave, color]),
    [[195, 100, 100, 0.5, "#ff0000"], [100, 100, 100, 0.25, "#00ff00"]]);
});

test("the view waits one second, then returns to a moving player faster and faster", () => {
  const pan = { x: 300, y: -400 };
  assert.deepEqual(returnPan(pan, 1_000, true), pan);
  assert.deepEqual(returnPan(pan, 5_000, false), pan);
  assert.deepEqual(returnPan(pan, 1_100, true), { x: 270, y: -360 });
  assert.deepEqual(returnPan(pan, 9_000, true), { x: 0, y: 0 });
});

const near = (values: readonly number[]) => values.map((value) => Math.round(value));

test("a square minimap also shows its corners, and the arrow keeps to its edge", () => {
  const agents = [agent({ x: 5_900, y: -2_100 })];
  assert.deepEqual(place({ agents }), []);
  assert.deepEqual(place({ agents, shape: "square" }), [[190, 10]]);
  const { x, y, angle } = scene({ shape: "square", objective: { x: 9_000, y: 1_000 } }).objective!;
  assert.deepEqual([...near([x, y]), angle], [195, 5, Math.PI / 4]);
  const { north } = scene({ shape: "square", direction: { x: 1, y: 1 } });
  assert.deepEqual(near([north.x, north.y]), [0, 0]);
});

test("the letters turn with the map and stay inside the edge", () => {
  assert.deepEqual(scene({ letters: true, direction: { x: 1, y: 0 } }).letters.map(({ text, x, y }) => [text, ...near([x, y])]),
    [["N", 18, 100], ["E", 100, 18], ["S", 182, 100], ["W", 100, 182]]);
  // On a larger minimap the letter also clears the larger north arrow.
  assert.equal(scene({ letters: true, size: 400 }).letters[0]!.y, 28);
  assert.deepEqual(scene({}).letters, []);
});

test("the aggro circle follows the player while the view is panned", () => {
  const circle = (value: Partial<Input>) => scene({ range: 2_024, ...value }).aggro;
  assert.deepEqual(circle({}), { x: 100, y: 100, radius: 50 });
  assert.deepEqual(circle({ pan: { x: 1_012, y: 0 } }), { x: 50, y: 100, radius: 50 });
});

test("characters stay large enough to see at the range of the Compass", () => {
  const agents = [agent({ id: 1, x: 5_100, y: -3_000 }), agent({ id: 2, x: 5_200, y: -3_000, boss: true }), agent({ id: 3, x: 5_300, y: -3_000, kind: "item" })];
  const { dots } = scene({ agents, range: 5_000, size: 320 });
  assert.deepEqual(dots.map(({ radius }) => Math.round(radius * 10) / 10).sort((a, b) => a - b), [1.5, 5, 5, 6.3]);
});

test("the size setting changes every mark by the same share", () => {
  const agents = [agent({ x: 5_100, y: -3_000 }), agent({ x: 5_200, y: -3_000, kind: "item" })];
  const sizes = (markSize: number) => dotsOf({ agents, range: 25_000, markSize }).map(({ radius }) => radius).sort((a, b) => a - b);
  assert.deepEqual([sizes(100), sizes(200)], [[1.5, 5], [3, 10]]);
  assert.equal(scene({ markSize: 200 }).dots[0]!.radius, 20);
});

test("an escape skill shows its range, and the way it moves the player from a living target in range", () => {
  const target = (value: Partial<NearbyAgent>) => ({ escape: true, targetId: 1, agents: [agent({ x: 4_000, y: -3_000, ...value })], range: 2_000 });
  const shown = scene(target({}));
  assert.deepEqual(shown.rings.map(({ x, y, radius, color }) => [x, y, radius, color]), [[100, 100, 18, "#881188"]]);
  assert.deepEqual(shown.lines.map(({ x1, y1, x2, y2 }) => near([x1, y1, x2, y2])), [[113, 100, 123, 100]]);
  for (const value of [{ x: 3_700 }, { dead: true }, { kind: "item" }] as const) assert.deepEqual(scene(target(value)).lines, []);
  assert.deepEqual(scene({}).rings, []);
});

test("a shadow step shows the return place, its earshot and the way back", () => {
  const { rings, lines, dots } = scene({ returnPlace: { x: 5_000, y: -2_500 } });
  assert.deepEqual(rings.map(({ x, y, radius, color }) => [x, y, radius, color]), [[100, 50, 101.2, "#800080"]]);
  assert.deepEqual(lines.map(({ x1, y1, x2, y2 }) => [x1, y1, x2, y2]), [[100, 50, 100, 100]]);
  assert.deepEqual([dots[0]!.x, dots[0]!.y, dots[0]!.color, dots.length], [100, 50, "#800080", 2]);
});

test("a boss has the color of its profession, darker when hurt", () => {
  const agents = [agent({ x: 5_100, y: -3_000, boss: true, profession: 1 }), agent({ x: 5_200, y: -3_000, boss: true, profession: 10, hurt: true }),
    agent({ x: 5_300, y: -3_000, profession: 6 }), agent({ x: 5_400, y: -3_000, boss: true })];
  assert.deepEqual(dotsOf({ agents }).map(({ color }) => color), ["#eeaa33", "#27277c", "#f00000", "#f00000"]);
});

test("other quests are marked once for each place, without the active one", () => {
  const objective = { x: 5_500, y: -3_000 };
  const quests = [{ x: 5_000, y: -2_500 }, { x: 5_000, y: -2_500 }, { x: 900_000, y: -3_000 }, objective];
  assert.deepEqual(scene({ objective, quests }).quests, [{ x: 100, y: 50, angle: null }, { x: 195, y: 100, angle: Math.PI / 2 }]);
  assert.equal(scene({ quests }).quests.length, 3);
});
