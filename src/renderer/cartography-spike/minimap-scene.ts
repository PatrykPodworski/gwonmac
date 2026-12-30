/**
 * Projects nearby agents, range rings, and walkable ground into one minimap.
 * It is pure geometry: the overlay owns drawing, placement, and settings.
 *
 * Colors, sizes, shapes and markers follow GWToolbox++ `AgentRenderer.cpp`,
 * `SymbolsRenderer.cpp` and `RangeRenderer.cpp` under its MIT License. See
 * THIRD-PARTY-NOTICES.md.
 */
import {
  COMPASS_RANGE_INDICATORS,
  compassRangeColor,
  type CompassRangeTheme,
} from "../../shared/compass-ranges.js";
import type { MinimapShape } from "../../shared/minimap-settings.js";
import type { NearbyAgent } from "../companion-agent-snapshot.js";
import type { CompassRangeSelection } from "./compass-range-layer.js";
import type { MaskTransform } from "./map-projections.js";
import type { MinimapGroundPlace } from "./minimap-ground.js";
import type { MinimapMarks } from "./minimap-marks.js";

export type MinimapDirection = Readonly<{ x: number; y: number }>;
export const MINIMAP_NORTH: MinimapDirection = Object.freeze({ x: 0, y: 1 });

export type MinimapDot = Readonly<{
  x: number;
  y: number;
  radius: number;
  color: string;
  shape: "tear" | "star" | "square";
  /** Clockwise from right on the screen: where the agent looks. */
  angle: number;
  /** The player's current target. */
  target: boolean;
}>;
export type MinimapObjective = Readonly<{
  x: number;
  y: number;
  /** Clockwise from up when the objective is outside the range, otherwise null. */
  angle: number | null;
}>;
export type MinimapLine = Readonly<{ x1: number; y1: number; x2: number; y2: number; color: string; opacity: number }>;
export type MinimapScene = Readonly<{
  shape: MinimapShape;
  center: number;
  radius: number;
  /** Maps ground image pixels to minimap pixels. */
  ground: MaskTransform | null;
  /** Where enemies notice the player. */
  aggro: Readonly<{ x: number; y: number; radius: number }>;
  rings: readonly Readonly<{ x: number; y: number; radius: number; color: string; opacity: number }>[];
  lines: readonly MinimapLine[];
  /** Areas of spirits, stronger toward the edge. */
  areas: readonly Readonly<{ x: number; y: number; radius: number; color: string }>[];
  dots: readonly MinimapDot[];
  /** `wave` goes from 0 to 1 while the ring grows to `reach`. */
  pings: readonly Readonly<{ x: number; y: number; size: number; reach: number; wave: number; color: string }>[];
  /** The way to the objective, from the player. */
  route: readonly Readonly<{ x: number; y: number }>[];
  objective: MinimapObjective | null;
  /** Quests that are not active. */
  quests: readonly MinimapObjective[];
  /** Half the length of the cross in the middle while the view is away from the player. */
  cross: number | null;
  /** The point of the edge to the north. */
  north: Readonly<{ x: number; y: number; angle: number }>;
  /** N, E, S and W near the edge. */
  letters: readonly Readonly<{ text: string; x: number; y: number }>[];
}>;

/** Colors and sizes are the GWToolbox++ defaults. A size is a radius in world units. */
const LOOKS = Object.freeze({
  dead: ["#320000", 100],
  gadget: ["#0000c8", 50],
  item: ["#0000f0", 25],
  minion: ["#008060", 50],
  spirit: ["#608000", 100],
  npc: ["#99ff99", 100],
  ally: ["#00b300", 100],
  neutral: ["#0000dc", 100],
  enemy: ["#f00000", 100],
} as const);
const HURT_SHADE = 0x50;
/** From Warrior to Dervish. */
const PROFESSION_COLORS = Object.freeze([
  "#eeaa33", "#55aa00", "#4444bb", "#00aa55", "#8800aa", "#bb3333", "#aa0088", "#00aaaa", "#996600", "#7777cc",
]);
const DEAD_FRIEND = "#00640064";
const SELF = "#ff8000";
const DEAD_SELF = "#ff800064";
const BOSS_SIZE = 125;
/** Far zooms keep a character visible at 5 pixels and an item at 1.5 pixels. */
const MIN_PIXELS_PER_UNIT = 0.05;
const MIN_RADIUS = 1.5;
const ESCAPE = "#881188";
const ESCAPE_UNITS = 360;
const CAST_UNITS = 1_248;
const RETURN = "#800080";
const RETURN_OPACITY = 200 / 255;
const RETURN_LINE_OPACITY = 48 / 255;
const COMPASS_UNITS = 5_000;
const EARSHOT_UNITS = 1_012;
const AREA_UNITS = 3_500;
const CROSS_UNITS = 150;
const RETURN_DELAY_MS = 1_000;
/** World units between a Control-click and the character it selects. */
const SELECT_UNITS = 600;
const PING_UNITS = 192;
const PING_REACH_UNITS = 1_000;
const DRAWING = "#ffffff";
const AREA_COLORS = Object.freeze({
  "edge-of-extinction": "#00ff00", "quickening-zephyr": "#0000ff", winnowing: "#00ffff",
});
/** Later layers draw above earlier ones: enemies cover allies, and players cover both. */
const LAYERS = Object.keys(LOOKS) as (keyof typeof LOOKS)[];
const TARGET_LAYER = LAYERS.length;
const PLAYER_LAYER = TARGET_LAYER + 1;

const darker = (color: string) => `#${[1, 3, 5].map((at) =>
  Math.max(0, Number.parseInt(color.slice(at, at + 2), 16) - HURT_SHADE).toString(16).padStart(2, "0")).join("")}`;

function lookOf(agent: NearbyAgent): Readonly<{ layer: number; color: string; units: number }> {
  if (agent.dead) {
    const friend = agent.kind !== "enemy" && agent.kind !== "neutral";
    return { layer: 0, color: friend ? DEAD_FRIEND : LOOKS.dead[0], units: LOOKS.dead[1] };
  }
  const [color, units] = LOOKS[agent.kind];
  const alive = agent.kind === "enemy" && agent.boss && agent.profession !== null
    ? PROFESSION_COLORS[agent.profession - 1]! : color;
  return {
    layer: agent.player ? PLAYER_LAYER : LAYERS.indexOf(agent.kind),
    color: agent.kind === "enemy" && agent.hurt ? darker(alive) : alive,
    units: agent.boss ? BOSS_SIZE : units,
  };
}

export function projectMinimap(input: Readonly<{
  size: number;
  /** World units from the player to the edge. */
  range: number;
  /** Screen-up as a world direction. */
  direction: MinimapDirection;
  player: Readonly<{ x: number; y: number; facing: MinimapDirection; dead: boolean }>;
  /** World units from the player to the middle of the view. */
  pan: Readonly<{ x: number; y: number }>;
  agents: readonly NearbyAgent[];
  targetId: number | null;
  objective: Readonly<{ x: number; y: number }> | null;
  route: readonly Readonly<{ x: number; y: number }>[] | null;
  quests: readonly Readonly<{ x: number; y: number }>[];
  ranges: readonly CompassRangeSelection[];
  theme: CompassRangeTheme;
  ground: MinimapGroundPlace | null;
  shape: MinimapShape;
  letters: boolean;
  /** Percent of the normal mark size. */
  markSize: number;
  /** The player has a skill that moves away from the target. */
  escape: boolean;
  /** Where a shadow step returns the player. */
  returnPlace: Readonly<{ x: number; y: number }> | null;
  marks: MinimapMarks;
}>): MinimapScene | null {
  const length = Math.hypot(input.direction.x, input.direction.y);
  if (![input.size, input.range, length, input.player.x, input.player.y, input.pan.x, input.pan.y].every(Number.isFinite)
    || input.size <= 0 || input.range <= 0 || length === 0) return null;
  const center = input.size / 2;
  const radius = center;
  const scale = radius / input.range;
  const sin = input.direction.x / length;
  const cos = input.direction.y / length;
  const markScale = input.markSize / 100;
  const pixelsPerUnit = Math.max(scale, MIN_PIXELS_PER_UNIT) * markScale;

  /** Pixels from the center; `down` grows toward the bottom of the screen. */
  const place = (point: Readonly<{ x: number; y: number }>) => {
    const east = (point.x - input.player.x - input.pan.x) * scale;
    const north = (point.y - input.player.y - input.pan.y) * scale;
    return { right: cos * east - sin * north, down: -sin * east - cos * north };
  };

  /** Pixels from the middle toward the edge: 1 radius is the edge in each direction. */
  const reach = input.shape === "square"
    ? (right: number, down: number) => Math.max(Math.abs(right), Math.abs(down))
    : Math.hypot;

  const self = place(input.player);
  const selfX = center + self.right;
  const selfY = center + self.down;
  const angleOf = ({ x, y }: MinimapDirection) => Math.atan2(-sin * x - cos * y, cos * x - sin * y);

  const visible = input.agents.flatMap((agent) => {
    const { right, down } = place(agent);
    return reach(right, down) > radius ? [] : [{ agent, x: center + right, y: center + down }];
  });
  const dots = visible.map(({ agent, x, y }) => {
    const { layer, color, units } = lookOf(agent);
    const target = agent.id === input.targetId;
    return { layer: target ? Math.max(layer, TARGET_LAYER) : layer, dot: Object.freeze({
      x, y, color, target,
      radius: Math.max(MIN_RADIUS * markScale, units * pixelsPerUnit),
      shape: agent.kind === "item" || agent.kind === "gadget" ? "square" as const
        : agent.quest && !agent.dead ? "star" as const : "tear" as const,
      angle: angleOf(agent.facing),
    }) };
  }).sort((left, right) => left.layer - right.layer).map(({ dot }) => dot);
  dots.push(Object.freeze({
    x: selfX, y: selfY, radius: LOOKS.ally[1] * pixelsPerUnit, color: input.player.dead ? DEAD_SELF : SELF,
    shape: "tear", angle: angleOf(input.player.facing), target: false,
  }));

  const areas = input.agents.flatMap((agent) => {
    if (agent.spirit === null || agent.dead) return [];
    const { right, down } = place(agent);
    return [Object.freeze({ x: center + right, y: center + down, radius: AREA_UNITS * scale, color: AREA_COLORS[agent.spirit] })];
  });

  let ground: MaskTransform | null = null;
  if (input.ground !== null) {
    const step = scale * input.ground.unitsPerPixel;
    const { right, down } = place({ x: input.ground.left, y: input.ground.top });
    // Image rows grow to the south and world Y grows to the north.
    ground = Object.freeze({
      a: step * cos, b: -step * sin, c: step * sin, d: step * cos, e: center + right, f: center + down,
    });
  }

  const route = (input.route ?? []).map((point) => {
    const { right, down } = place(point);
    return Object.freeze({ x: center + right, y: center + down });
  });

  const questMark = (quest: Readonly<{ x: number; y: number }>): MinimapObjective => {
    const { right, down } = place(quest);
    const distance = reach(right, down);
    const edge = radius * 0.95;
    return Object.freeze(distance <= edge
      ? { x: center + right, y: center + down, angle: null }
      : { x: center + right / distance * edge, y: center + down / distance * edge, angle: Math.atan2(right, -down) });
  };
  const objective = input.objective === null ? null : questMark(input.objective);
  // Several quests can lead to one place.
  const others = new Map(input.quests
    .filter(({ x, y }) => x !== input.objective?.x || y !== input.objective.y).map((quest) => [`${quest.x}:${quest.y}`, quest]));

  const ring = (x: number, y: number, units: number, color: string, opacity: number) =>
    Object.freeze({ x, y, radius: units * scale, color, opacity });
  const rings = input.ranges.flatMap(({ id, opacity }) => {
    const range = COMPASS_RANGE_INDICATORS.find((candidate) => candidate.id === id);
    if (range === undefined || range.units > input.range) return [];
    return [ring(selfX, selfY, range.units, compassRangeColor(range, input.theme), opacity / 100)];
  });
  if (input.range > COMPASS_UNITS) rings.push(ring(selfX, selfY, COMPASS_UNITS, "#666611", 1));
  // Enemies in this ring notice a character who resurrects the dead ally.
  const fallen = visible.find(({ agent }) => agent.id === input.targetId && agent.kind === "ally" && agent.dead);
  if (fallen !== undefined) rings.push(ring(fallen.x, fallen.y, EARSHOT_UNITS, "#d6d6d6", 0.4));

  const lines: MinimapLine[] = [];
  const line = (from: ReturnType<typeof place>, to: ReturnType<typeof place>, color: string, opacity: number) =>
    lines.push(Object.freeze({
      x1: center + from.right, y1: center + from.down, x2: center + to.right, y2: center + to.down, color, opacity,
    }));
  if (input.escape) {
    rings.push(ring(selfX, selfY, ESCAPE_UNITS, ESCAPE, 1));
    const target = input.agents.find(({ id }) => id === input.targetId);
    if (target !== undefined && target.kind !== "item" && target.kind !== "gadget" && !target.dead && !input.player.dead) {
      const x = input.player.x - target.x;
      const y = input.player.y - target.y;
      const distance = Math.hypot(x, y);
      const away = (units: number) => place({ x: input.player.x + x / distance * units, y: input.player.y + y / distance * units });
      if (distance > 0 && distance < CAST_UNITS) line(away(260), away(460), ESCAPE, 1);
    }
  }
  for (const { from, to, opacity } of input.marks.strokes) line(place(from), place(to), DRAWING, opacity);
  // The ring grows twice as fast in the first second. A ping outside the range stays at the edge.
  const pings = input.marks.pings.map(({ x, y, ageMs, color }) => {
    const mark = questMark({ x, y });
    return Object.freeze({
      x: mark.x, y: mark.y, color, size: Math.max(MIN_RADIUS * 2, PING_UNITS * scale), reach: PING_REACH_UNITS * scale,
      wave: (ageMs < 1_000 ? ageMs * 2 : ageMs) % 1_000 / 1_000,
    });
  });
  if (input.returnPlace !== null) {
    const { right, down } = place(input.returnPlace);
    rings.push(ring(center + right, center + down, EARSHOT_UNITS, RETURN, RETURN_OPACITY));
    line(place(input.returnPlace), self, RETURN, RETURN_LINE_OPACITY);
    dots.unshift(Object.freeze({
      x: center + right, y: center + down, radius: LOOKS.ally[1] * pixelsPerUnit, color: RETURN,
      shape: "square", angle: 0, target: false,
    }));
  }

  /** The place where the direction to a world side meets the edge, moved inside by `inset`. */
  const edgeOf = (east: number, north: number, inset: number) => {
    const right = cos * east - sin * north;
    const down = -sin * east - cos * north;
    const length = (radius - inset) / reach(right, down);
    return { x: center + right * length, y: center + down * length };
  };
  // The north arrow covers a tenth of the radius.
  const letterInset = radius * 0.1 + 8;
  const letters = input.letters ? ([["N", 0, 1], ["E", 1, 0], ["S", 0, -1], ["W", -1, 0]] as const)
    .map(([text, east, north]) => Object.freeze({ text, ...edgeOf(east, north, letterInset) })) : [];

  return Object.freeze({
    shape: input.shape, lines: Object.freeze(lines), letters: Object.freeze(letters),
    center, radius, ground, aggro: Object.freeze({ x: selfX, y: selfY, radius: EARSHOT_UNITS * scale }), rings: Object.freeze(rings), areas: Object.freeze(areas), dots: Object.freeze(dots),
    pings: Object.freeze(pings),
    route: Object.freeze(route), objective, quests: Object.freeze([...others.values()].map(questMark)),
    cross: input.pan.x === 0 && input.pan.y === 0 ? null : CROSS_UNITS * scale,
    north: Object.freeze({ ...edgeOf(0, 1, 0), angle: Math.atan2(-sin, cos) }),
  });
}

type Pan = Readonly<{ x: number; y: number }>;

/** Moves the view so the grabbed place stays under the pointer. */
export function panAfterDrag(pan: Pan, drag: Readonly<{
  direction: MinimapDirection; unitsPerPixel: number; right: number; down: number;
}>): Pan {
  const length = Math.hypot(drag.direction.x, drag.direction.y);
  const sin = drag.direction.x / length;
  const cos = drag.direction.y / length;
  return Object.freeze({
    x: pan.x - (cos * drag.right - sin * drag.down) * drag.unitsPerPixel,
    y: pan.y + (sin * drag.right + cos * drag.down) * drag.unitsPerPixel,
  });
}

/** The character nearest to a place on the screen, given in pixels from the middle. */
export function characterAt(view: Readonly<{
  direction: MinimapDirection; unitsPerPixel: number; right: number; down: number;
  player: Readonly<{ x: number; y: number }>; pan: Pan;
}>, agents: readonly NearbyAgent[]): number | null {
  const moved = panAfterDrag(view.pan, { ...view, right: -view.right, down: -view.down });
  const x = view.player.x + moved.x;
  const y = view.player.y + moved.y;
  let nearest: number | null = null;
  let distance = SELECT_UNITS;
  for (const agent of agents) {
    const away = Math.hypot(agent.x - x, agent.y - y);
    if (agent.kind === "item" || agent.kind === "gadget" || away >= distance) continue;
    nearest = agent.id;
    distance = away;
  }
  return nearest;
}

/** One frame of the way back to a player who moves again, as GWToolbox++ does it. */
export function returnPan(pan: Pan, sinceDragMs: number, playerMoves: boolean): Pan {
  const distance = Math.hypot(pan.x, pan.y);
  if (distance === 0 || !playerMoves || sinceDragMs <= RETURN_DELAY_MS) return pan;
  const step = Math.min((sinceDragMs - RETURN_DELAY_MS) * 0.5, 500);
  if (step >= distance) return Object.freeze({ x: 0, y: 0 });
  const left = 1 - step / distance;
  return Object.freeze({ x: pan.x * left, y: pan.y * left });
}
