/**
 * Finds the way over walkable ground from the player to the quest objective.
 *
 * The ground is the pathing trapezoids and the ways between them, as the
 * reachability kernel copies them. A search picks the trapezoids to cross. The
 * line is then pulled tight, so it bends only at corners. Trimming the passed
 * part follows GWToolbox++ `QuestModule.cpp` under its MIT License. See
 * THIRD-PARTY-NOTICES.md.
 */
export type RoutePoint = Readonly<{ x: number; y: number }>;
export type RouteGround = Readonly<{
  /** Top left, top right, top, bottom left, bottom right and bottom of each trapezoid. */
  corners: Float32Array;
  /** Pairs of trapezoid numbers. */
  links: Uint16Array;
  start: number | null;
}>;
type Segment = Readonly<{ ax: number; ay: number; bx: number; by: number }>;

/** An objective may stand on a rock or behind a counter, but not on another map. */
const GOAL_REACH = 1_500;
const EDGE_TOLERANCE = 1;
const SEARCH_DISTANCE = 166;
const SEARCH_INTERVAL_MS = 250;
const FAILED_INTERVAL_MS = 10_000;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

function nearestIn(corners: Float32Array, index: number, point: RoutePoint): RoutePoint {
  const at = index * 6;
  const y = clamp(point.y, corners[at + 5]!, corners[at + 2]!);
  const { left, right } = sidesAt(corners, index, y);
  return { x: clamp(point.x, left, right), y };
}

function sidesAt(corners: Float32Array, index: number, y: number): Readonly<{ left: number; right: number }> {
  const at = index * 6;
  const height = corners[at + 2]! - corners[at + 5]!;
  const share = height <= 0 ? 0 : (y - corners[at + 5]!) / height;
  return {
    left: corners[at + 3]! + (corners[at]! - corners[at + 3]!) * share,
    right: corners[at + 4]! + (corners[at + 1]! - corners[at + 4]!) * share,
  };
}

/** The line that two linked trapezoids share. */
function shared(corners: Float32Array, from: number, to: number): Segment {
  const a = from * 6;
  const b = to * 6;
  const flat = (y: number, left: number, right: number): Segment | null =>
    right < left ? null : { ax: left, ay: y, bx: right, by: y };
  if (Math.abs(corners[a + 2]! - corners[b + 5]!) <= EDGE_TOLERANCE) {
    const edge = flat(corners[a + 2]!, Math.max(corners[a]!, corners[b + 3]!), Math.min(corners[a + 1]!, corners[b + 4]!));
    if (edge !== null) return edge;
  }
  if (Math.abs(corners[a + 5]! - corners[b + 2]!) <= EDGE_TOLERANCE) {
    const edge = flat(corners[a + 5]!, Math.max(corners[a + 3]!, corners[b]!), Math.min(corners[a + 4]!, corners[b + 1]!));
    if (edge !== null) return edge;
  }
  const top = Math.min(corners[a + 2]!, corners[b + 2]!);
  const bottom = Math.max(corners[a + 5]!, corners[b + 5]!);
  if (top >= bottom) {
    const middle = (top + bottom) / 2;
    const east = sidesAt(corners, to, middle);
    const west = sidesAt(corners, from, middle);
    const side = east.left + east.right > west.left + west.right ? "right" : "left";
    return { ax: sidesAt(corners, from, top)[side], ay: top, bx: sidesAt(corners, from, bottom)[side], by: bottom };
  }
  const { x, y } = nearestIn(corners, to, { x: (corners[a]! + corners[a + 1]!) / 2, y: (corners[a + 2]! + corners[a + 5]!) / 2 });
  return { ax: x, ay: y, bx: x, by: y };
}

function nearestOn({ ax, ay, bx, by }: Segment, x: number, y: number): RoutePoint {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const share = length === 0 ? 0 : clamp(((x - ax) * dx + (y - ay) * dy) / length, 0, 1);
  return { x: ax + dx * share, y: ay + dy * share };
}

/** A smallest-first queue of trapezoid numbers. */
function createQueue() {
  const items: number[] = [];
  const costs: number[] = [];
  const swap = (a: number, b: number) => {
    [items[a], items[b]] = [items[b]!, items[a]!];
    [costs[a], costs[b]] = [costs[b]!, costs[a]!];
  };
  return {
    push(item: number, cost: number) {
      let at = items.push(item) - 1;
      costs.push(cost);
      while (at > 0) {
        const parent = (at - 1) >> 1;
        if (costs[parent]! <= costs[at]!) break;
        swap(at, parent);
        at = parent;
      }
    },
    pop(): number | null {
      if (items.length === 0) return null;
      swap(0, items.length - 1);
      const item = items.pop()!;
      costs.pop();
      for (let at = 0; ;) {
        const left = at * 2 + 1;
        const right = left + 1;
        let least = at;
        if (left < items.length && costs[left]! < costs[least]!) least = left;
        if (right < items.length && costs[right]! < costs[least]!) least = right;
        if (least === at) return item;
        swap(at, least);
        at = least;
      }
    },
  };
}

export function findGroundRoute(ground: RouteGround, from: RoutePoint, to: RoutePoint): readonly RoutePoint[] | null {
  const { corners, links } = ground;
  const count = corners.length / 6;
  const first = new Uint32Array(count + 1);
  for (let at = 0; at < links.length; at += 2) first[links[at]! + 1]! += 1;
  for (let index = 0; index < count; index += 1) first[index + 1]! += first[index]!;
  const next = first.slice();
  const targets = new Uint16Array(links.length / 2);
  for (let at = 0; at < links.length; at += 2) targets[next[links[at]!]!++] = links[at + 1]!;

  const reachable = (index: number) => first[index + 1]! > first[index]!;
  const closest = (point: RoutePoint) => {
    let distance = Infinity;
    let places: number[] = [];
    for (let index = 0; index < count; index += 1) {
      if (!reachable(index) && index !== ground.start) continue;
      const { x, y } = nearestIn(corners, index, point);
      const away = Math.hypot(point.x - x, point.y - y);
      if (away < distance) { distance = away; places = [index]; }
      else if (away === distance) places.push(index);
    }
    return { distance, places };
  };
  const start = ground.start ?? closest(from).places[0];
  const { distance, places } = closest(to);
  if (start === undefined || distance > GOAL_REACH) return null;
  const goals = new Set(places);
  const end = nearestIn(corners, places[0]!, to);

  const cost = new Float64Array(count).fill(Infinity);
  const parent = new Int32Array(count).fill(-1);
  const enterX = new Float64Array(count);
  const enterY = new Float64Array(count);
  const done = new Uint8Array(count);
  const queue = createQueue();
  cost[start] = 0;
  enterX[start] = from.x;
  enterY[start] = from.y;
  queue.push(start, 0);
  let goal = -1;
  for (let index = queue.pop(); index !== null; index = queue.pop()) {
    if (done[index] === 1) continue;
    if (goals.has(index)) { goal = index; break; }
    done[index] = 1;
    const x = enterX[index]!;
    const y = enterY[index]!;
    for (let at = first[index]!; at < first[index + 1]!; at += 1) {
      const other = targets[at]!;
      if (done[other] === 1) continue;
      const edge = shared(corners, index, other);
      // Cross where the straight way to the goal is nearest to the shared line.
      const denominator = (end.x - x) * (edge.by - edge.ay) - (end.y - y) * (edge.bx - edge.ax);
      const share = denominator === 0 ? 0
        : ((edge.ax - x) * (edge.by - edge.ay) - (edge.ay - y) * (edge.bx - edge.ax)) / denominator;
      const aim = share > 0 ? { x: x + (end.x - x) * share, y: y + (end.y - y) * share } : { x, y };
      const cross = nearestOn(edge, aim.x, aim.y);
      const total = cost[index]! + Math.hypot(cross.x - x, cross.y - y);
      if (total >= cost[other]!) continue;
      cost[other] = total;
      parent[other] = index;
      enterX[other] = cross.x;
      enterY[other] = cross.y;
      queue.push(other, total + Math.hypot(end.x - cross.x, end.y - cross.y));
    }
  }
  if (goal < 0) return null;
  const gates: Segment[] = [];
  for (let index = goal; parent[index]! >= 0; index = parent[index]!) {
    const before = parent[index]!;
    const edge = shared(corners, before, index);
    // `a` must be on the left hand of a player who walks from `before` to `index`.
    const inside = middleOf(corners, before);
    const side = (edge.bx - edge.ax) * (inside.y - edge.ay) - (edge.by - edge.ay) * (inside.x - edge.ax);
    gates.push(side < 0 ? edge : { ax: edge.bx, ay: edge.by, bx: edge.ax, by: edge.ay });
  }
  gates.reverse();
  return pullTight(from, gates, end);
}

function middleOf(corners: Float32Array, index: number): RoutePoint {
  const at = index * 6;
  return {
    x: (corners[at]! + corners[at + 1]! + corners[at + 3]! + corners[at + 4]!) / 4,
    y: (corners[at + 2]! + corners[at + 5]!) / 2,
  };
}

/** The shortest line through all gates in order, as the simple funnel algorithm finds it. */
function pullTight(from: RoutePoint, gates: readonly Segment[], to: RoutePoint): readonly RoutePoint[] {
  const lefts = [...gates.map(({ ax, ay }): RoutePoint => ({ x: ax, y: ay })), to];
  const rights = [...gates.map(({ bx, by }): RoutePoint => ({ x: bx, y: by })), to];
  const turn = (a: RoutePoint, b: RoutePoint, c: RoutePoint) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const same = (a: RoutePoint, b: RoutePoint) => a.x === b.x && a.y === b.y;
  const route: RoutePoint[] = [from];
  let apex = from;
  let left = from;
  let right = from;
  let leftAt = -1;
  let rightAt = -1;
  const bendAt = (corner: RoutePoint) => {
    if (!same(corner, route.at(-1)!)) route.push(corner);
    apex = left = right = corner;
  };
  for (let at = 0; at < lefts.length; at += 1) {
    const nextLeft = lefts[at]!;
    const nextRight = rights[at]!;
    if (turn(apex, right, nextRight) >= 0) {
      if (same(apex, right) || turn(apex, left, nextRight) < 0) {
        right = nextRight;
        rightAt = at;
      } else {
        bendAt(left);
        at = rightAt = leftAt;
        continue;
      }
    }
    if (turn(apex, left, nextLeft) <= 0) {
      if (same(apex, left) || turn(apex, right, nextLeft) > 0) {
        left = nextLeft;
        leftAt = at;
      } else {
        bendAt(right);
        at = leftAt = rightAt;
      }
    }
  }
  if (route.length === 1 || !same(to, route.at(-1)!)) route.push(to);
  return route;
}

/** Keeps one route and searches again only after the player walked away from the last search. */
export function createQuestRoute() {
  let route: RoutePoint[] | null = null;
  let searchedFrom: RoutePoint = { x: 0, y: 0 };
  let searchedTo: RoutePoint | null = null;
  let searchedAt = -Infinity;
  let searchedCorners: Float32Array | null = null;
  let searchedLinks = 0;
  const away = (a: RoutePoint, b: RoutePoint) => Math.hypot(a.x - b.x, a.y - b.y);
  const trim = (points: RoutePoint[], player: RoutePoint) => {
    while (points.length > 2) {
      const [a, b] = points as [RoutePoint, RoutePoint];
      const length = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
      const passed = length === 0 || ((player.x - a.x) * (b.x - a.x) + (player.y - a.y) * (b.y - a.y)) / length >= 1;
      if (!passed) return;
      points.shift();
    }
  };
  return Object.freeze({
    /** The points of the route from the player to `objective`, or null without a way. */
    update(ground: RouteGround | null, player: RoutePoint, objective: RoutePoint | null, now: number): readonly RoutePoint[] | null {
      if (ground === null || objective === null) {
        route = null;
        searchedTo = null;
        return null;
      }
      const changed = searchedTo === null || searchedTo.x !== objective.x || searchedTo.y !== objective.y
        || searchedCorners !== ground.corners || searchedLinks !== ground.links.length;
      const due = now - searchedAt >= (route === null ? FAILED_INTERVAL_MS : SEARCH_INTERVAL_MS)
        && away(player, searchedFrom) >= SEARCH_DISTANCE;
      if (changed || due) {
        const found = findGroundRoute(ground, player, objective);
        route = found === null ? null : [...found];
        searchedFrom = { x: player.x, y: player.y };
        searchedTo = { x: objective.x, y: objective.y };
        searchedAt = now;
        searchedCorners = ground.corners;
        searchedLinks = ground.links.length;
      }
      if (route === null) return null;
      trim(route, player);
      return [{ x: player.x, y: player.y }, ...route.slice(1)];
    },
  });
}
