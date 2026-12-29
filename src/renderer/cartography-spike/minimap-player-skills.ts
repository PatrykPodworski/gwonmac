/**
 * Decides what the player's skills add to the minimap: the ground a shadow
 * step returns to, and whether an escape skill is equipped. It also keeps the
 * targets the player marked.
 *
 * The rules follow GWToolbox++ `Minimap.cpp`, `RangeRenderer.cpp` and
 * `AgentRenderer.cpp` under its MIT License. See THIRD-PARTY-NOTICES.md.
 */
import type { NearbyAgent } from "../companion-agent-snapshot.js";

type Point = Readonly<{ x: number; y: number }>;

/** Heart of Shadow and Viper's Defense move the player away from the target. */
const ESCAPE_SKILLS: readonly number[] = [1_032, 769];
/** Shadow of Haste and Shadow Walk return the player when they end. */
const RETURN_SKILLS: readonly number[] = [929, 1_650];

export const hasEscapeSkill = (skills: readonly number[] | null): boolean =>
  skills?.some((skill) => ESCAPE_SKILLS.includes(skill)) ?? false;

/** The effect starts after the step, so the last place without it is the place to return to. */
export function createReturnPlace() {
  let before: Point | null = null;
  let place: Point | null = null;
  let map = 0;
  return Object.freeze({
    /** `effects` are the skills of the player's effects, or null while they are unknown. */
    update(mapId: number, player: Point, effects: readonly number[] | null): Point | null {
      if (mapId !== map || effects === null) {
        map = mapId;
        before = place = null;
        if (effects === null) return null;
      }
      if (effects.some((skill) => RETURN_SKILLS.includes(skill))) place ??= before;
      else {
        place = null;
        before = { x: player.x, y: player.y };
      }
      return place;
    },
  });
}

export function createMarkedTargets() {
  let map = 0;
  const marks = new Map<number, string>();
  const identity = (agent: NearbyAgent) => `${agent.kind}:${agent.player}`;
  const enter = (mapId: number) => {
    if (mapId !== map) marks.clear();
    map = mapId;
  };
  return Object.freeze({
    /** Marks the target, or clears its mark. */
    toggle(mapId: number, target: NearbyAgent | undefined): void {
      enter(mapId);
      if (target !== undefined && !marks.delete(target.id)) marks.set(target.id, identity(target));
    },
    /** The game uses a number again after its agent is gone, so another kind of agent loses the mark. */
    current(mapId: number, agents: readonly NearbyAgent[]): ReadonlySet<number> {
      enter(mapId);
      for (const agent of agents) {
        const marked = marks.get(agent.id);
        if (marked !== undefined && marked !== identity(agent)) marks.delete(agent.id);
      }
      return new Set(marks.keys());
    },
  });
}
