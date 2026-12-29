/**
 * Projects nearby agents, range rings, and walkable terrain into one minimap.
 * It is pure geometry: the overlay owns drawing, placement, and settings.
 */
import {
  COMPASS_RANGE_INDICATORS,
  compassRangeColor,
  type CompassRangeTheme,
} from "../../shared/compass-ranges.js";
import type { NearbyAgent } from "../companion-agent-snapshot.js";
import type { CompassRangeSelection } from "./compass-range-layer.js";
import { GAME_UNITS_PER_MAP_UNIT, type MaskTransform } from "./map-projections.js";

export type MinimapDirection = Readonly<{ x: number; y: number }>;
export const MINIMAP_NORTH: MinimapDirection = Object.freeze({ x: 0, y: 1 });

export type MinimapDot = Readonly<{
  x: number;
  y: number;
  radius: number;
  color: string;
  /** A dead agent is an outline, so its state does not depend on color. */
  hollow: boolean;
  /** The player's current target. */
  target: boolean;
}>;
export type MinimapObjective = Readonly<{
  x: number;
  y: number;
  /** Clockwise from up when the objective is outside the range, otherwise null. */
  angle: number | null;
}>;
export type MinimapScene = Readonly<{
  center: number;
  radius: number;
  /** Maps terrain raster pixels to minimap pixels. */
  terrain: MaskTransform | null;
  rings: readonly Readonly<{ radius: number; color: string; opacity: number }>[];
  dots: readonly MinimapDot[];
  objective: MinimapObjective | null;
}>;

const COLORS = Object.freeze({
  enemy: "#ff4f45",
  neutral: "#ffd35a",
  player: "#6db7ff",
  ally: "#5fdc6d",
  spirit: "#c79bff",
  minion: "#2f9c57",
  npc: "#a9d8a0",
  dead: "#9aa09b",
});
/** Later entries draw above earlier ones, so an enemy is never hidden by an ally. */
const LAYERS = ["dead", "npc", "minion", "ally", "spirit", "player", "neutral", "enemy"] as const;

function layerOf(agent: NearbyAgent): (typeof LAYERS)[number] {
  if (agent.dead) return "dead";
  return agent.player && agent.side === "ally" ? "player" : agent.side;
}

export function projectMinimap(input: Readonly<{
  size: number;
  /** World units from the player to the edge. */
  range: number;
  /** Screen-up as a world direction. */
  direction: MinimapDirection;
  player: Readonly<{ x: number; y: number }>;
  agents: readonly NearbyAgent[];
  targetId: number | null;
  objective: Readonly<{ x: number; y: number }> | null;
  ranges: readonly CompassRangeSelection[];
  theme: CompassRangeTheme;
  terrain: Readonly<{
    mapLeft: number;
    mapTop: number;
    mapUnitsPerPixel: number;
    /** Map position of the world origin. */
    anchorX: number;
    anchorY: number;
  }> | null;
}>): MinimapScene | null {
  const length = Math.hypot(input.direction.x, input.direction.y);
  if (![input.size, input.range, length, input.player.x, input.player.y].every(Number.isFinite)
    || input.size <= 0 || input.range <= 0 || length === 0) return null;
  const center = input.size / 2;
  const radius = center;
  const scale = radius / input.range;
  const sin = input.direction.x / length;
  const cos = input.direction.y / length;
  const dotRadius = Math.min(6, Math.max(2.5, input.size / 90));

  /** Pixels from the center; `down` grows toward the bottom of the screen. */
  const place = (point: Readonly<{ x: number; y: number }>) => {
    const east = (point.x - input.player.x) * scale;
    const north = (point.y - input.player.y) * scale;
    return { right: cos * east - sin * north, down: -sin * east - cos * north };
  };

  const dots = input.agents.flatMap((agent) => {
    const { right, down } = place(agent);
    if (Math.hypot(right, down) > radius) return [];
    const layer = layerOf(agent);
    return [{ layer: LAYERS.indexOf(layer), dot: Object.freeze({
      x: center + right,
      y: center + down,
      radius: layer === "enemy" ? dotRadius * 1.25 : dotRadius,
      color: COLORS[layer],
      hollow: agent.dead,
      target: agent.id === input.targetId,
    }) }];
  }).sort((left, right) => left.layer - right.layer).map(({ dot }) => dot);

  let terrain: MaskTransform | null = null;
  if (input.terrain !== null) {
    const { mapLeft, mapTop, mapUnitsPerPixel, anchorX, anchorY } = input.terrain;
    const perMapUnit = scale * GAME_UNITS_PER_MAP_UNIT;
    const a = perMapUnit * cos;
    const b = -perMapUnit * sin;
    const left = mapLeft - (anchorX + input.player.x / GAME_UNITS_PER_MAP_UNIT);
    // Map Y grows to the south and world Y grows to the north.
    const top = mapTop - (anchorY - input.player.y / GAME_UNITS_PER_MAP_UNIT);
    terrain = Object.freeze({
      a: a * mapUnitsPerPixel, b: b * mapUnitsPerPixel,
      c: -b * mapUnitsPerPixel, d: a * mapUnitsPerPixel,
      e: center + a * left - b * top,
      f: center + b * left + a * top,
    });
  }

  let objective: MinimapObjective | null = null;
  if (input.objective !== null) {
    const { right, down } = place(input.objective);
    const distance = Math.hypot(right, down);
    const edge = radius * 0.92;
    objective = Object.freeze(distance <= edge
      ? { x: center + right, y: center + down, angle: null }
      : { x: center + right / distance * edge, y: center + down / distance * edge, angle: Math.atan2(right, -down) });
  }

  const rings = input.ranges.flatMap(({ id, opacity }) => {
    const range = COMPASS_RANGE_INDICATORS.find((candidate) => candidate.id === id);
    if (range === undefined || range.units > input.range) return [];
    return [Object.freeze({ radius: range.units * scale, color: compassRangeColor(range, input.theme), opacity: opacity / 100 })];
  });
  return Object.freeze({ center, radius, terrain, rings: Object.freeze(rings), dots: Object.freeze(dots), objective });
}
