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
const RECORDS_AT = 52;
const RECORD_BYTES = 24;
const STATE = Object.freeze({ dead: 1 << 8, player: 1 << 9, boss: 1 << 10, quest: 1 << 11, hurt: 1 << 12 });
const SPIRIT_SHIFT = 16;
const KNOWN_STATE = 0xff | STATE.dead | STATE.player | STATE.boss | STATE.quest | STATE.hurt | 0xff << SPIRIT_SHIFT;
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
      /** The map holds more agents than one publication can carry. */
      truncated: boolean;
      agents: readonly NearbyAgent[];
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
  const direction = (at: number): Direction =>
    Object.freeze({ x: view.getFloat32(at, true), y: view.getFloat32(at + 4, true) });
  const player = Object.freeze({
    x: view.getFloat32(24, true), y: view.getFloat32(28, true), facing: direction(44),
    dead: (view.getUint32(40, true) & STATE.dead) !== 0,
  });
  if (mapId === 0 || !validDirection(player.facing) || !validPosition(player.x) || !validPosition(player.y)) return waiting("snapshot");
  const objective = (flags & FLAGS.objective) === 0
    ? null : Object.freeze({ x: view.getFloat32(32, true), y: view.getFloat32(36, true) });
  if (objective !== null && (!validPosition(objective.x) || !validPosition(objective.y))) return waiting("snapshot");
  const agents: NearbyAgent[] = [];
  for (let index = 0; index < count; index += 1) {
    const at = RECORDS_AT + index * RECORD_BYTES;
    const state = view.getUint32(at + 4, true);
    const kind = KINDS[(state & 0xff) - 1];
    const spirit = AREA_SPIRITS[state >>> SPIRIT_SHIFT];
    const facing = direction(at + 16);
    const x = view.getFloat32(at + 8, true);
    const y = view.getFloat32(at + 12, true);
    if (kind === undefined || spirit === undefined || (state & ~KNOWN_STATE) !== 0
      || !validDirection(facing) || !validPosition(x) || !validPosition(y)) return waiting("snapshot");
    agents.push(Object.freeze({
      id: view.getUint32(at, true), x, y, facing, kind, spirit,
      dead: (state & STATE.dead) !== 0, player: (state & STATE.player) !== 0, boss: (state & STATE.boss) !== 0,
      quest: (state & STATE.quest) !== 0, hurt: (state & STATE.hurt) !== 0,
    }));
  }
  if (view.getUint32(8, true) !== sequence) return waiting("snapshot");
  return Object.freeze({
    status: "ready", sequence, mapId, player, objective,
    truncated: (flags & FLAGS.truncated) !== 0, agents: Object.freeze(agents),
  });
}

export function createAgentObservationInstallation(available: boolean) {
  return createCompanionRegionInstallation<NearbyAgentState>({
    available, name: "agents", bytes: ABI.bytes,
    waiting: waiting("unavailable"), stale: waiting("unavailable"),
    freshness: CONTINUOUS_COMPANION_FRESHNESS,
  });
}
