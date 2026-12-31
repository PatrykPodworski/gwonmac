/**
 * Keeps the pings and drawings that players make on the Compass visible for a
 * short time on the minimap. The kernel gives each one once; this module owns
 * their age.
 *
 * Times and session rules follow GWToolbox++ `PingsLinesRenderer.cpp` under its
 * MIT License. See THIRD-PARTY-NOTICES.md.
 */
import type { CompassMark } from "../companion-agent-snapshot.js";

type Point = Readonly<{ x: number; y: number }>;
export type MinimapPing = Readonly<{ x: number; y: number; ageMs: number; color: string }>;
export type MinimapStroke = Readonly<{ from: Point; to: Point; opacity: number }>;
export type MinimapMarks = Readonly<{ pings: readonly MinimapPing[]; strokes: readonly MinimapStroke[] }>;

export const NO_MARKS: MinimapMarks = Object.freeze({ pings: Object.freeze([]), strokes: Object.freeze([]) });
const PING_MS = 3_000;
const STROKE_MS = 5_000;
/** A stroke loses its color during its last two seconds. */
const FADE_MS = 2_000;
const MAX_PINGS = 8;
const MAX_STROKES = 1_024;
const PLAYER_PING = "#ff0000";

export function createCompassMarks() {
  let map: number | null = null;
  let seen: number | null = null;
  let pings: Readonly<{ x: number; y: number; color: string; start: number }>[] = [];
  let strokes: Readonly<{ from: Point; to: Point; start: number }>[] = [];
  /** The session and the last point of each player's drawing. */
  const pens = new Map<number, Readonly<{ session: number; at: Point }>>();
  const add = ({ player, session, points }: CompassMark, now: number) => {
    const first = points[0]!;
    const pen = player === null ? undefined : pens.get(player);
    const continues = pen !== undefined && pen.session === session;
    if (player === null || (!continues && points.length === 1)) {
      const color = player === null ? `#${(session & 0xffffff).toString(16).padStart(6, "0")}` : PLAYER_PING;
      if (pings.length < MAX_PINGS) pings.push({ ...first, color, start: now });
    }
    if (player === null) return;
    let from = continues ? pen.at : first;
    for (const to of points) {
      if (to.x !== from.x || to.y !== from.y) strokes.push({ from, to, start: now });
      from = to;
    }
    strokes = strokes.slice(-MAX_STROKES);
    pens.set(player, { session, at: from });
  };
  return Object.freeze({
    /** `mapId` is null while the minimap is hidden; marks made meanwhile are skipped. */
    update(mapId: number | null, marks: readonly CompassMark[], now: number): MinimapMarks {
      if (mapId === null || mapId !== map) {
        map = mapId;
        seen = null;
        pings = [];
        strokes = [];
        pens.clear();
      }
      if (mapId === null) return NO_MARKS;
      const newest = marks.at(-1)?.id ?? 0;
      if (seen !== null) for (const mark of marks) if (mark.id > seen) add(mark, now);
      seen = Math.max(seen ?? 0, newest);
      pings = pings.filter(({ start }) => now - start < PING_MS);
      strokes = strokes.filter(({ start }) => now - start < STROKE_MS);
      return Object.freeze({
        pings: Object.freeze(pings.map(({ x, y, color, start }) => Object.freeze({ x, y, color, ageMs: now - start }))),
        strokes: Object.freeze(strokes.map(({ from, to, start }) =>
          Object.freeze({ from, to, opacity: Math.min(1, (STROKE_MS - now + start) / FADE_MS) }))),
      });
    },
  });
}
