/**
 * Finds the way over walkable ground from the player to the quest objective.
 *
 * The ground is the pathing trapezoids and the ways between them, as the
 * reachability kernel copies them. One search from the objective measures the
 * way from every crossing, so the line does not jump while the player walks.
 * It is then pulled tight, so it bends only at corners.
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
/** The search can cross a shared line at its ends and at places this far apart. */
const CROSSING_STEP = 300;
const MAX_CROSSINGS = 24;
/**
 * The game links every piece on one side of a doorway to every piece on the
 * other side. A link over a gap costs more than the way through touching pieces.
 */
const GAP_TOLERANCE = 8;
const GAP_COST = 10;
/** A large map takes about 90 ms to measure, so each frame does a part of it. */
const FRAME_WORK_MS = 4;
const CLOCK_INTERVAL = 256;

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

/** The line two touching pieces share. A player who crosses it has the first point on the left hand. */
function shared(corners: Float32Array, from: number, to: number): Segment {
  const a = from * 6;
  const b = to * 6;
  const upward = Math.abs(corners[a + 2]! - corners[b + 5]!);
  const downward = Math.abs(corners[a + 5]! - corners[b + 2]!);
  // A very low piece can match both ways.
  const up = upward === downward ? middleOf(corners, to).y >= middleOf(corners, from).y : upward < downward;
  if (Math.min(upward, downward) <= EDGE_TOLERANCE) {
    const [own, other] = up ? [a, b + 3] : [a + 3, b];
    const left = Math.max(corners[own]!, corners[other]!);
    const right = Math.min(corners[own + 1]!, corners[other + 1]!);
    const y = corners[a + (up ? 2 : 5)]!;
    if (right >= left) return up ? { ax: left, ay: y, bx: right, by: y } : { ax: right, ay: y, bx: left, by: y };
  }
  const top = Math.min(corners[a + 2]!, corners[b + 2]!);
  const bottom = Math.max(corners[a + 5]!, corners[b + 5]!);
  const middle = (top + bottom) / 2;
  const next = sidesAt(corners, to, middle);
  const here = sidesAt(corners, from, middle);
  const east = next.left + next.right > here.left + here.right;
  const at = (y: number) => sidesAt(corners, from, y)[east ? "right" : "left"];
  return east ? { ax: at(top), ay: top, bx: at(bottom), by: bottom } : { ax: at(bottom), ay: bottom, bx: at(top), by: top };
}

type Crossing = Segment & Readonly<{ gap: number }>;

/** A crossing over a gap leads from its first point to its second. */
function crossingOf(corners: Float32Array, from: number, to: number): Crossing {
  const edge = shared(corners, from, to);
  const middle = { x: (edge.ax + edge.bx) / 2, y: (edge.ay + edge.by) / 2 };
  const touches = [from, to].every((index) => {
    const { x, y } = nearestIn(corners, index, middle);
    return Math.hypot(x - middle.x, y - middle.y) <= GAP_TOLERANCE;
  });
  if (touches) return { ...edge, gap: 0 };
  let leave = nearestIn(corners, from, middleOf(corners, to));
  let enter = nearestIn(corners, to, leave);
  for (let round = 0; round < 4; round += 1) {
    leave = nearestIn(corners, from, enter);
    enter = nearestIn(corners, to, leave);
  }
  return { ax: leave.x, ay: leave.y, bx: enter.x, by: enter.y, gap: Math.hypot(enter.x - leave.x, enter.y - leave.y) };
}

/** A smallest-first queue of numbers. */
function createQueue() {
  const items: number[] = [];
  const costs: number[] = [];
  return {
    push(item: number, cost: number) {
      let at = items.length;
      while (at > 0) {
        const parent = (at - 1) >> 1;
        if (costs[parent]! <= cost) break;
        items[at] = items[parent]!;
        costs[at] = costs[parent]!;
        at = parent;
      }
      items[at] = item;
      costs[at] = cost;
    },
    pop(): number | null {
      const first = items[0];
      if (first === undefined) return null;
      const item = items.pop()!;
      const cost = costs.pop()!;
      const length = items.length;
      if (length === 0) return first;
      let at = 0;
      for (let child = 1; child < length; child = at * 2 + 1) {
        if (child + 1 < length && costs[child + 1]! < costs[child]!) child += 1;
        if (costs[child]! >= cost) break;
        items[at] = items[child]!;
        costs[at] = costs[child]!;
        at = child;
      }
      items[at] = item;
      costs[at] = cost;
      return first;
    },
  };
}

/** The way to one objective from everywhere on the ground, or null when it is too far from the ground. */
function measureGround(ground: RouteGround, to: RoutePoint) {
  const { corners, links } = ground;
  const count = corners.length / 6;
  const total = links.length / 2;
  const group = (side: 0 | 1) => {
    const first = new Uint32Array(count + 1);
    for (let link = 0; link < total; link += 1) first[links[link * 2 + side]! + 1]! += 1;
    for (let index = 0; index < count; index += 1) first[index + 1]! += first[index]!;
    const next = first.slice();
    const items = new Uint32Array(total);
    for (let link = 0; link < total; link += 1) items[next[links[link * 2 + side]!]!++] = link;
    return (index: number) => items.subarray(first[index]!, first[index + 1]!);
  };
  const leaving = group(0);
  const entering = group(1);
  const onGround = (index: number) => leaving(index).length > 0 || index === ground.start;
  const closest = (point: RoutePoint) => {
    let distance = Infinity;
    let places: number[] = [];
    for (let index = 0; index < count; index += 1) {
      if (!onGround(index)) continue;
      const { x, y } = nearestIn(corners, index, point);
      const away = Math.hypot(point.x - x, point.y - y);
      if (away < distance) { distance = away; places = [index]; }
      else if (away === distance) places.push(index);
    }
    return { distance, places };
  };
  const { distance, places } = closest(to);
  if (places.length === 0 || distance > GOAL_REACH) return null;
  const goals = new Set(places);
  const end = nearestIn(corners, places[0]!, to);

  const crossings = Array.from({ length: total }, (_, link) => crossingOf(corners, links[link * 2]!, links[link * 2 + 1]!));
  /** Crossing places have one number each; those of one link are together. */
  const firstNode = new Uint32Array(total + 1);
  crossings.forEach(({ ax, ay, bx, by, gap }, link) => {
    const steps = gap > 0 ? 1 : clamp(Math.ceil(Math.hypot(bx - ax, by - ay) / CROSSING_STEP) + 1, 2, MAX_CROSSINGS);
    firstNode[link + 1] = firstNode[link]! + steps;
  });
  const size = firstNode[total]!;
  const linkOf = new Uint32Array(size);
  /** Where the player leaves one piece and enters the next; the same place without a gap. */
  const leaveX = new Float64Array(size);
  const leaveY = new Float64Array(size);
  const enterX = new Float64Array(size);
  const enterY = new Float64Array(size);
  crossings.forEach(({ ax, ay, bx, by, gap }, link) => {
    const start = firstNode[link]!;
    const steps = firstNode[link + 1]! - start;
    for (let step = 0; step < steps; step += 1) {
      const node = start + step;
      const share = gap > 0 ? 0 : step / (steps - 1);
      linkOf[node] = link;
      leaveX[node] = ax + (bx - ax) * share;
      leaveY[node] = ay + (by - ay) * share;
      enterX[node] = gap > 0 ? bx : leaveX[node]!;
      enterY[node] = gap > 0 ? by : leaveY[node]!;
    }
  });
  const cost = new Float64Array(size).fill(Infinity);
  const next = new Int32Array(size).fill(-1);
  const queue = createQueue();
  const reach = (link: number, x: number, y: number, rest: number, after: number) => {
    const fixed = rest + crossings[link]!.gap * GAP_COST;
    for (let node = firstNode[link]!; node < firstNode[link + 1]!; node += 1) {
      const all = fixed + Math.hypot(x - enterX[node]!, y - enterY[node]!);
      if (all >= cost[node]!) continue;
      cost[node] = all;
      next[node] = after;
      queue.push(node, all);
    }
  };
  for (const goal of goals) for (const link of entering(goal)) reach(link, end.x, end.y, 0, -1);
  const done = new Uint8Array(size);
  /** Measures until `late` says stop, and returns true when nothing is left. */
  const measure = (late: () => boolean): boolean => {
    for (let count = 1; ; count += 1) {
      const node = queue.pop();
      if (node === null) return true;
      if (done[node] === 0) {
        done[node] = 1;
        const link = linkOf[node]!;
        for (const before of entering(links[link * 2]!)) {
          if (links[before * 2] !== links[link * 2 + 1]) reach(before, leaveX[node]!, leaveY[node]!, cost[node]!, node);
        }
      }
      if (count % CLOCK_INTERVAL === 0 && late()) return false;
    }
  };

  /** The best first crossing from a place in one piece. */
  const leave = (index: number, from: RoutePoint) => {
    let best = { all: goals.has(index) ? Math.hypot(end.x - from.x, end.y - from.y) : Infinity, node: -1 };
    for (const link of leaving(index)) {
      for (let node = firstNode[link]!; node < firstNode[link + 1]!; node += 1) {
        const all = cost[node]! + Math.hypot(leaveX[node]! - from.x, leaveY[node]! - from.y);
        if (all < best.all) best = { all, node };
      }
    }
    return best;
  };
  return Object.freeze({
    measure,
    /**
     * The piece under the player. Levels can overlap: the game's own answer
     * comes first, then the last piece and its neighbors. The game answers a
     * few times each second, so its answer can be one the player already left.
     */
    pieceAt(point: RoutePoint, start: number | null, last: number | null): number | null {
      const under = closest(point).places;
      if (start !== null && under.includes(start)) return start;
      if (last !== null && under.includes(last)) return last;
      const beside = last === null ? [] : [...leaving(last)].map((link) => links[link * 2 + 1]!);
      const candidates = under.filter((index) => beside.includes(index));
      return (candidates.length > 0 ? candidates : under)
        .reduce<number | null>((best, index) => best === null || leave(index, point).all < leave(best, point).all ? index : best, null);
    },
    routeFrom(index: number, from: RoutePoint): readonly RoutePoint[] | null {
      const { all, node: first } = leave(index, from);
      if (all === Infinity) return null;
      const gates: Segment[] = [];
      for (let node = first; node >= 0; node = next[node]!) {
        const edge = crossings[linkOf[node]!]!;
        if (edge.gap > 0) {
          gates.push({ ax: edge.ax, ay: edge.ay, bx: edge.ax, by: edge.ay }, { ax: edge.bx, ay: edge.by, bx: edge.bx, by: edge.by });
          continue;
        }
        gates.push(edge);
      }
      return pullTight(from, gates, end);
    },
  });
}

export function findGroundRoute(ground: RouteGround, from: RoutePoint, to: RoutePoint): readonly RoutePoint[] | null {
  const measured = measureGround(ground, to);
  measured?.measure(() => false);
  const piece = measured?.pieceAt(from, ground.start, null) ?? null;
  return measured === null || piece === null ? null : measured.routeFrom(piece, from);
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

/** Measures the ground once for each objective, then follows the player. */
export function createQuestRoute(clock: () => number = () => performance.now()) {
  let measured: ReturnType<typeof measureGround> = null;
  let goal: RoutePoint | null = null;
  let corners: Float32Array | null = null;
  let links = 0;
  let piece: number | null = null;
  let ready = false;
  return Object.freeze({
    /** The points of the route from the player to `objective`, or null without a way. */
    update(ground: RouteGround | null, player: RoutePoint, objective: RoutePoint | null): readonly RoutePoint[] | null {
      if (ground === null || objective === null) {
        measured = null;
        goal = null;
        piece = null;
        return null;
      }
      if (corners !== ground.corners) piece = null;
      if (goal === null || goal.x !== objective.x || goal.y !== objective.y || corners !== ground.corners || links !== ground.links.length) {
        measured = measureGround(ground, objective);
        ready = false;
        goal = { x: objective.x, y: objective.y };
        corners = ground.corners;
        links = ground.links.length;
      }
      if (measured === null) return null;
      if (!ready) {
        const end = clock() + FRAME_WORK_MS;
        ready = measured.measure(() => clock() >= end);
        if (!ready) return null;
      }
      piece = measured.pieceAt(player, ground.start, piece);
      return piece === null ? null : measured.routeFrom(piece, player);
    },
  });
}
