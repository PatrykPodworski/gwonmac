/**
 * Strict decoder for the companion's bounded nearby-agent publication.
 *
 * A torn, malformed, loading or non-PvE publication withdraws every agent, so
 * the minimap never shows a dot from an earlier map.
 */
import { COMPANION_ABI } from "../shared/companion-abi.js";
import { createCompanionRegionInstallation } from "./companion-region-installation.js";
import { CONTINUOUS_COMPANION_FRESHNESS } from "./companion-sequence-feed.js";

const ABI = COMPANION_ABI.agents;
const MAGIC = 0x4147_5747;
const FLAGS = Object.freeze({ ready: 1, loading: 2, truncated: 4, objective: 8 });
const KNOWN_FLAGS = FLAGS.ready | FLAGS.loading | FLAGS.truncated | FLAGS.objective;
const QUEST_LIMIT = 32;
const RECORDS_AT = 312;
const RECORD_BYTES = 28;
const MARKS = Object.freeze({ count: 7_480, slots: 7_484, limit: 16, bytes: 144, points: 16 });
/** World units of one step on the Compass, as GWToolbox++ uses it. */
const MARK_UNITS = 96;
const STATE = Object.freeze({ dead: 1 << 8, player: 1 << 9, boss: 1 << 10, quest: 1 << 11, hurt: 1 << 12 });
const SPIRIT_SHIFT = 16;
const PROFESSION_SHIFT = 24;
const PROFESSIONS = 10;
const KNOWN_STATE = 0xff | 0xf << PROFESSION_SHIFT | STATE.dead | STATE.player | STATE.boss | STATE.quest | STATE.hurt | 0xff << SPIRIT_SHIFT;
const KINDS = Object.freeze(["ally", "neutral", "enemy", "spirit", "minion", "npc", "item", "gadget"] as const);
/** Spirits that change the rules of a whole area. */
const AREA_SPIRITS = Object.freeze([null, "edge-of-extinction", "quickening-zephyr", "winnowing"] as const);
const POSITION_LIMIT = 1_000_000;

type Direction = Readonly<{ x: number; y: number }>;
export type NearbyAgent = Readonly<{
  id: number;
  x: number;
  y: number;
  facing: Direction;
  /** The side of a character, or what else it is. */
  kind: (typeof KINDS)[number];
  dead: boolean;
  player: boolean;
  boss: boolean;
  /** It carries a quest marker. */
  quest: boolean;
  /** At or below 90% health. */
  hurt: boolean;
  spirit: (typeof AREA_SPIRITS)[number];
  /** From 1, Warrior, to 10, Dervish. */
  profession: number | null;
  /** The creature number; zero for a player or a thing. */
  model: number;
}>;
/** One ping, or a part of one drawing, on the Compass. */
export type CompassMark = Readonly<{
  /** Grows with each mark. */
  id: number;
  /** Null for a ping of the game itself. */
  player: number | null;
  session: number;
  points: readonly Direction[];
}>;
export type NearbyAgentState =
  | Readonly<{ status: "waiting"; reason: "loading" | "unavailable" | "snapshot" }>
  | Readonly<{
      status: "ready";
      sequence: number;
      mapId: number;
      player: Readonly<{ x: number; y: number; facing: Direction; dead: boolean }>;
      /** Where the active quest leads on this map, however far away it is. */
      objective: Readonly<{ x: number; y: number }> | null;
      /** Markers of the other quests in the log. */
      quests: readonly Readonly<{ x: number; y: number }>[];
      /** The map holds more agents than one publication can carry. */
      truncated: boolean;
      agents: readonly NearbyAgent[];
      marks: readonly CompassMark[];
    }>;

const waiting = (reason: Extract<NearbyAgentState, { status: "waiting" }>["reason"]): NearbyAgentState =>
  Object.freeze({ status: "waiting", reason });
const validDirection = ({ x, y }: Direction) => Math.abs(x) <= 1.01 && Math.abs(y) <= 1.01;
const validPosition = (value: number) => Number.isFinite(value) && Math.abs(value) <= POSITION_LIMIT;

export function readCompanionAgents(buffer: ArrayBuffer, pointer: number): NearbyAgentState {
  if (!Number.isInteger(pointer) || pointer <= 0 || pointer % 4 !== 0
    || pointer + ABI.bytes > buffer.byteLength) return waiting("unavailable");
  const view = new DataView(buffer, pointer, ABI.bytes);
  const sequence = view.getUint32(8, true);
  if ((sequence & 1) !== 0 || view.getUint32(0, true) !== MAGIC
    || view.getUint16(4, true) !== ABI.abi || view.getUint16(6, true) !== ABI.bytes) {
    return waiting("snapshot");
  }
  const flags = view.getUint32(12, true);
  const mapId = view.getUint32(16, true);
  const count = view.getUint32(20, true);
  if ((flags & ~KNOWN_FLAGS) !== 0 || count > ABI.records) return waiting("snapshot");
  if ((flags & FLAGS.ready) === 0) {
    return waiting((flags & FLAGS.loading) !== 0 ? "loading" : "unavailable");
  }
  const point = (at: number): Direction =>
    Object.freeze({ x: view.getFloat32(at, true), y: view.getFloat32(at + 4, true) });
  const player = Object.freeze({
    x: view.getFloat32(24, true), y: view.getFloat32(28, true), facing: point(44),
    dead: (view.getUint32(40, true) & STATE.dead) !== 0,
  });
  if (mapId === 0 || !validDirection(player.facing) || !validPosition(player.x) || !validPosition(player.y)) return waiting("snapshot");
  const objective = (flags & FLAGS.objective) === 0
    ? null : Object.freeze({ x: view.getFloat32(32, true), y: view.getFloat32(36, true) });
  if (objective !== null && (!validPosition(objective.x) || !validPosition(objective.y))) return waiting("snapshot");
  const questCount = view.getUint32(52, true);
  if (questCount > QUEST_LIMIT) return waiting("snapshot");
  const quests = Array.from({ length: questCount }, (_, index) => point(56 + index * 8));
  if (!quests.every(({ x, y }) => validPosition(x) && validPosition(y))) return waiting("snapshot");
  const agents: NearbyAgent[] = [];
  for (let index = 0; index < count; index += 1) {
    const at = RECORDS_AT + index * RECORD_BYTES;
    const state = view.getUint32(at + 4, true);
    const kind = KINDS[(state & 0xff) - 1];
    const spirit = AREA_SPIRITS[state >>> SPIRIT_SHIFT & 0xff];
    const profession = state >>> PROFESSION_SHIFT;
    const facing = point(at + 16);
    const x = view.getFloat32(at + 8, true);
    const y = view.getFloat32(at + 12, true);
    if (kind === undefined || spirit === undefined || (state & ~KNOWN_STATE) !== 0 || profession > PROFESSIONS
      || !validDirection(facing) || !validPosition(x) || !validPosition(y)) return waiting("snapshot");
    agents.push(Object.freeze({
      id: view.getUint32(at, true), x, y, facing, kind, spirit,
      profession: profession === 0 ? null : profession, model: view.getUint32(at + 24, true),
      dead: (state & STATE.dead) !== 0, player: (state & STATE.player) !== 0, boss: (state & STATE.boss) !== 0,
      quest: (state & STATE.quest) !== 0, hurt: (state & STATE.hurt) !== 0,
    }));
  }
  const newest = view.getUint32(MARKS.count, true);
  const marks: CompassMark[] = [];
  for (let id = Math.max(1, newest - MARKS.limit + 1); id <= newest; id += 1) {
    const at = MARKS.slots + (id - 1) % MARKS.limit * MARKS.bytes;
    const length = view.getUint32(at + 12, true);
    if (view.getUint32(at, true) !== id || length === 0 || length > MARKS.points) return waiting("snapshot");
    const points = Array.from({ length }, (_, index) => Object.freeze({
      x: view.getInt32(at + 16 + index * 8, true) * MARK_UNITS, y: view.getInt32(at + 20 + index * 8, true) * MARK_UNITS,
    }));
    // Other players choose these points, so one bad drawing must not hide the minimap.
    if (!points.every(({ x, y }) => validPosition(x) && validPosition(y))) continue;
    const player = view.getUint32(at + 4, true);
    marks.push(Object.freeze({ id, player: player === 0 ? null : player, session: view.getUint32(at + 8, true), points: Object.freeze(points) }));
  }
  if (view.getUint32(8, true) !== sequence) return waiting("snapshot");
  return Object.freeze({
    status: "ready", sequence, mapId, player, objective, quests: Object.freeze(quests),
    truncated: (flags & FLAGS.truncated) !== 0, agents: Object.freeze(agents), marks: Object.freeze(marks),
  });
}

export function createAgentObservationInstallation(available: boolean) {
  return createCompanionRegionInstallation<NearbyAgentState>({
    available, name: "agents", bytes: ABI.bytes,
    waiting: waiting("unavailable"), stale: waiting("unavailable"),
    freshness: CONTINUOUS_COMPANION_FRESHNESS,
  });
}
