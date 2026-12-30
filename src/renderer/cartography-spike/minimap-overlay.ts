/**
 * Owns the minimap window: its saved box, zoom, and positioning mode.
 * A locked minimap passes clicks to the game. It keeps the scroll wheel, for
 * zoom, a drag with Shift, which moves the view away from the player, and a
 * press with Control, which selects a character. Geometry lives in the scene.
 */
import { captureCornerPosition, restoreCornerPosition } from "../../shared/corner-position.js";
import type { CompassRangeTheme } from "../../shared/compass-ranges.js";
import {
  MINIMAP_RANGE_MAX,
  MINIMAP_RANGE_MIN,
  MINIMAP_SIZE_MAX,
  MINIMAP_SIZE_MIN,
  type MinimapPlacement,
  type MinimapShape,
} from "../../shared/minimap-settings.js";
import type { NearbyAgent } from "../companion-agent-snapshot.js";
import { createNonActivatingSurface } from "../non-activating-surface.js";
import type { CompassRangeSelection } from "./compass-range-layer.js";
import type { MinimapMarks } from "./minimap-marks.js";
import { createMinimapGround, type MinimapGround } from "./minimap-ground.js";
import { paintMinimap } from "./minimap-paint.js";
import { characterAt, panAfterDrag, projectMinimap, returnPan, type MinimapDirection } from "./minimap-scene.js";

const GROUND = "#999999";
const NO_PAN: Readonly<{ x: number; y: number }> = Object.freeze({ x: 0, y: 0 });
const WHEEL_SAVE_MS = 300;
/** Range change of one mouse-wheel step, which is 100 pixels of scroll. */
const WHEEL_ZOOM = 1.15;

export type MinimapChoices = Readonly<{ placement: MinimapPlacement; range: number }>;
export type MinimapContent = Readonly<{
  direction: MinimapDirection;
  player: Readonly<{ x: number; y: number; facing: MinimapDirection; dead: boolean }>;
  agents: readonly NearbyAgent[];
  targetId: number | null;
  objective: Readonly<{ x: number; y: number }> | null;
  /** World points from the player to the objective. */
  route: readonly Readonly<{ x: number; y: number }>[] | null;
  quests: readonly Readonly<{ x: number; y: number }>[];
  ranges: readonly CompassRangeSelection[];
  theme: CompassRangeTheme;
  shape: MinimapShape;
  letters: boolean;
  markSize: number;
  escape: boolean;
  returnPlace: Readonly<{ x: number; y: number }> | null;
  marks: MinimapMarks;
  /** Pathing trapezoids of this map; the same array while the map does not change. */
  corners: Float32Array | null;
}>;
export type MinimapOverlay = Readonly<{
  /** `null` content hides the window at once. The World Map covers it from 0 to 1. */
  update(content: MinimapContent | null, saved: MinimapChoices, covered: number): void;
  dispose(): void;
}>;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const sameChoices = (left: MinimapChoices, right: MinimapChoices) => left.range === right.range
  && left.placement.corner === right.placement.corner && left.placement.x === right.placement.x
  && left.placement.y === right.placement.y && left.placement.size === right.placement.size
  && left.placement.locked === right.placement.locked;

function iconButton(document: Document, className: string, label: string, path: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.title = label;
  button.setAttribute("aria-label", label);
  button.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="${path}" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>`;
  return button;
}

export function createMinimapOverlay(
  parent: HTMLElement,
  gameCanvas: HTMLCanvasElement,
  save: (choices: MinimapChoices) => Promise<unknown>,
  /** False when the game cannot take the request now. */
  selectTarget: (agentId: number) => boolean,
): MinimapOverlay {
  const document = parent.ownerDocument;
  const view = document.defaultView;
  if (view === null) throw new Error("The minimap requires a live document");
  const root = document.createElement("div");
  root.id = "minimap";
  root.hidden = true;
  const canvas = document.createElement("canvas");
  canvas.className = "minimap-canvas";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "Minimap");
  const move = document.createElement("button");
  move.type = "button";
  move.className = "minimap-move";
  move.setAttribute("aria-label", "Move minimap. Drag or use arrow keys. Plus and minus change the size. Scroll to zoom. Enter locks.");
  const lock = iconButton(document, "minimap-lock", "Lock minimap", "M3 7h10v7H3z M5 7V4a3 3 0 0 1 6 0v3");
  const resize = iconButton(document, "minimap-resize", "Resize minimap", "M3 13 13 3 M3 8v5h5 M8 3h5v5");
  const status = document.createElement("div");
  status.className = "minimap-status";
  status.setAttribute("role", "status");
  root.append(canvas, move, lock, resize, status);
  parent.append(root);
  const context = canvas.getContext("2d");
  const surface = createNonActivatingSurface(root, () => gameCanvas);

  let saved: MinimapChoices | null = null;
  /** The player's newer choice, shown until the settings owner reports a change. */
  let draft: MinimapChoices | null = null;
  let draftBase: MinimapChoices | null = null;
  let saving = 0;
  let wheelTimer = 0;
  let drag: Readonly<{
    target: HTMLElement; pointer: number; startX: number; startY: number;
    box: DOMRect; before: MinimapChoices | null;
  }> | null = null;
  let pan = NO_PAN;
  let panning: Readonly<{ pointer: number; x: number; y: number }> | null = null;
  let lastPan = 0;
  let selecting: Readonly<{ pointer: number; agentId: number | null }> | null = null;
  let agents: readonly NearbyAgent[] = [];
  let lastPlayer = NO_PAN;
  let direction: MinimapDirection = NO_PAN;
  let shape: MinimapShape = "circle";
  let ground: MinimapGround | null = null;
  let groundSource: Float32Array | null = null;
  const reducedMotion = view.matchMedia("(prefers-reduced-motion: reduce)");
  let disposed = false;

  const current = () => draft ?? saved;
  const viewport = () => {
    const { width, height } = gameCanvas.getBoundingClientRect();
    return { width, height, margin: 0 };
  };
  const fit = (size: number) => {
    const { width, height } = viewport();
    return Math.min(size, width, height);
  };
  const layout = (): number | null => {
    const choices = current();
    if (choices === null) return null;
    const bounds = gameCanvas.getBoundingClientRect();
    const size = fit(choices.placement.size);
    const point = restoreCornerPosition(choices.placement, viewport(), { width: size, height: size });
    if (point === null) return null;
    root.style.left = `${bounds.left + point.left}px`;
    root.style.top = `${bounds.top + point.top}px`;
    root.style.width = root.style.height = `${size}px`;
    root.dataset.locked = String(choices.placement.locked);
    root.dataset.side = choices.placement.corner.endsWith("right") ? "right" : "left";
    return size;
  };
  const change = (patch: Partial<MinimapChoices>) => {
    const choices = current();
    if (choices === null) return;
    if (draft === null) draftBase = saved;
    draft = Object.freeze({ ...choices, ...patch });
    layout();
  };
  const commit = () => {
    const choices = draft;
    if (choices === null || disposed) return;
    saving += 1;
    void save(choices).then(() => { status.textContent = ""; }, () => {
      if (draft === choices) draft = null;
      status.textContent = "The minimap could not be saved. Try again.";
    }).finally(() => { saving -= 1; layout(); });
  };
  const setBox = (left: number, top: number, size: number) => {
    const bounds = gameCanvas.getBoundingClientRect();
    const position = captureCornerPosition(
      { left: left - bounds.left, top: top - bounds.top }, viewport(), { width: size, height: size },
    );
    const choices = current();
    if (position !== null && choices !== null) {
      change({ placement: { ...position, size: Math.round(size), locked: choices.placement.locked } });
    }
  };
  const setSize = (box: DOMRect, wanted: number) => {
    const size = Math.round(clamp(wanted, MINIMAP_SIZE_MIN, Math.max(MINIMAP_SIZE_MIN, fit(MINIMAP_SIZE_MAX))));
    setBox(root.dataset.side === "right" ? box.right - size : box.left, box.top, size);
  };
  const endDrag = (keep: boolean) => {
    const ended = drag;
    if (ended === null) return;
    drag = null;
    if (ended.target.hasPointerCapture(ended.pointer)) ended.target.releasePointerCapture(ended.pointer);
    if (keep) commit();
    else { draft = ended.before; layout(); }
  };
  const lockPosition = () => {
    endDrag(false);
    const choices = current();
    if (choices === null) return;
    change({ placement: { ...choices.placement, locked: true } });
    commit();
    surface.releaseKeyboard();
  };
  for (const target of [move, resize]) {
    target.addEventListener("pointerdown", (event) => {
      if (drag !== null || !event.isPrimary || event.button !== 0) return;
      drag = { target, pointer: event.pointerId, startX: event.clientX, startY: event.clientY,
        box: root.getBoundingClientRect(), before: draft };
      target.setPointerCapture(event.pointerId);
    });
    target.addEventListener("pointermove", (event) => {
      if (drag?.pointer !== event.pointerId || drag.target !== target) return;
      const x = event.clientX - drag.startX;
      const y = event.clientY - drag.startY;
      if (target === move) setBox(drag.box.left + x, drag.box.top + y, drag.box.width);
      else setSize(drag.box, drag.box.width + Math.max(root.dataset.side === "right" ? -x : x, y));
    });
    target.addEventListener("pointerup", (event) => { if (drag?.pointer === event.pointerId) endDrag(true); });
    target.addEventListener("pointercancel", () => endDrag(false));
    target.addEventListener("lostpointercapture", () => endDrag(false));
  }
  const isOver = (event: MouseEvent): boolean => {
    if (root.hidden || root.dataset.covered === "true" || document.pointerLockElement !== null
      || !(event.target === gameCanvas || root.contains(event.target as Node))) return false;
    const box = root.getBoundingClientRect();
    const radius = box.width / 2;
    const x = Math.abs(event.clientX - box.left - radius);
    const y = Math.abs(event.clientY - box.top - radius);
    return (shape === "square" ? Math.max(x, y) : Math.hypot(x, y)) <= radius;
  };
  const zoomTo = (range: number) => change({ range: clamp(Math.round(range), MINIMAP_RANGE_MIN, MINIMAP_RANGE_MAX) });
  /** A locked minimap takes no pointer events, so the window finds the scrolls above it. */
  const zoom = (event: WheelEvent) => {
    const choices = current();
    if (choices === null || !isOver(event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.deltaY === 0) return;
    zoomTo(choices.range * WHEEL_ZOOM ** clamp(event.deltaY / 100, -3, 3));
    view.clearTimeout(wheelTimer);
    wheelTimer = view.setTimeout(() => {
      zoomTo(Math.round((current()?.range ?? MINIMAP_RANGE_MIN) / 100) * 100);
      commit();
    }, WHEEL_SAVE_MS);
  };
  const keepFromGame = (event: Event) => { event.preventDefault(); event.stopImmediatePropagation(); };
  const selectAt = (event: PointerEvent) => {
    const box = root.getBoundingClientRect();
    const agentId = characterAt({
      direction, unitsPerPixel: (current()?.range ?? 0) / (box.width / 2), player: lastPlayer, pan,
      right: event.clientX - box.left - box.width / 2, down: event.clientY - box.top - box.height / 2,
    }, agents);
    const before = selecting?.agentId ?? null;
    const asked = agentId !== null && agentId !== before && selectTarget(agentId);
    selecting = { pointer: event.pointerId, agentId: asked ? agentId : before };
  };
  /** macOS can report a press with Control as the right button. */
  const startSelect = (event: PointerEvent) => {
    if (!event.ctrlKey || event.shiftKey || !event.isPrimary || (event.button !== 0 && event.button !== 2)
      || panning !== null || !isOver(event)) return;
    keepFromGame(event);
    selecting = null;
    selectAt(event);
  };
  const moveSelect = (event: PointerEvent) => {
    if (selecting?.pointer !== event.pointerId) return;
    keepFromGame(event);
    if (isOver(event)) selectAt(event);
  };
  const endSelect = (event: PointerEvent) => {
    if (selecting?.pointer !== event.pointerId) return;
    keepFromGame(event);
    selecting = null;
  };
  const keepMenu = (event: MouseEvent) => { if (event.ctrlKey && isOver(event)) keepFromGame(event); };
  const startPan = (event: PointerEvent) => {
    if (!event.shiftKey || !event.isPrimary || event.button !== 0 || panning !== null || !isOver(event)) return;
    // A cancelled press sends no mouse events, so the game sees no click.
    keepFromGame(event);
    panning = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
  };
  const movePan = (event: PointerEvent) => {
    if (panning?.pointer !== event.pointerId) return;
    keepFromGame(event);
    const range = current()?.range ?? 0;
    pan = panAfterDrag(pan, {
      direction, unitsPerPixel: range / (root.getBoundingClientRect().width / 2),
      right: event.clientX - panning.x, down: event.clientY - panning.y,
    });
    panning = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
    lastPan = view.performance.now();
  };
  const endPan = (event: PointerEvent) => {
    if (panning?.pointer !== event.pointerId) return;
    keepFromGame(event);
    panning = null;
  };
  const pointerListeners = [
    ["pointerdown", startPan], ["pointermove", movePan], ["pointerup", endPan], ["pointercancel", endPan],
    ["pointerdown", startSelect], ["pointermove", moveSelect], ["pointerup", endSelect], ["pointercancel", endSelect],
  ] as const;
  move.addEventListener("keydown", (event) => {
    if (event.key === "Enter") { event.preventDefault(); lockPosition(); return; }
    const amount = event.shiftKey ? 10 : 1;
    const box = root.getBoundingClientRect();
    const step = ({ ArrowLeft: [-amount, 0], ArrowRight: [amount, 0], ArrowUp: [0, -amount], ArrowDown: [0, amount] } as
      Record<string, readonly [number, number]>)[event.key];
    if (step !== undefined) setBox(box.left + step[0], box.top + step[1], box.width);
    else if (event.key === "+" || event.key === "=") setSize(box, box.width + 10);
    else if (event.key === "-") setSize(box, box.width - 10);
    else return;
    event.preventDefault();
    commit();
  });
  lock.addEventListener("click", lockPosition);
  for (const name of ["keydown", "keyup", "pointerdown", "pointerup", "pointermove", "mousedown", "mouseup", "mousemove", "click", "contextmenu"]) {
    root.addEventListener(name, (event) => event.stopPropagation());
  }
  const cancelOnEscape = (event: KeyboardEvent) => {
    if (drag === null || event.key !== "Escape") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    endDrag(false);
  };
  const cancelDrag = () => endDrag(false);
  view.addEventListener("keydown", cancelOnEscape, true);
  view.addEventListener("blur", cancelDrag);
  view.addEventListener("wheel", zoom, { capture: true, passive: false });
  for (const [name, listener] of pointerListeners) view.addEventListener(name, listener, true);
  view.addEventListener("contextmenu", keepMenu, true);

  const hide = () => {
    endDrag(false);
    if (root.contains(document.activeElement)) surface.releaseKeyboard();
    root.hidden = true;
    delete root.dataset.covered;
    pan = NO_PAN;
    panning = null;
    selecting = null;
    agents = [];
  };
  return Object.freeze({
    update(content, next, covered) {
      if (disposed) return;
      saved = next;
      if (draft !== null && drag === null && saving === 0 && draftBase !== null && !sameChoices(next, draftBase)) {
        draft = null;
        draftBase = null;
      }
      const size = content === null ? null : layout();
      if (content === null || size === null || size <= 0 || context === null) { hide(); return; }
      if (covered > 0) {
        endDrag(false);
        if (root.contains(document.activeElement)) surface.releaseKeyboard();
        root.dataset.covered = "true";
        root.style.setProperty("--minimap-opacity", String(1 - covered));
        return;
      }
      if (content.corners !== groundSource) {
        ground = content.corners === null ? null : createMinimapGround(document, content.corners, GROUND);
        groundSource = content.corners;
      }
      direction = content.direction;
      agents = content.agents;
      shape = content.shape;
      const now = view.performance.now();
      const playerMoves = content.player.x !== lastPlayer.x || content.player.y !== lastPlayer.y;
      lastPlayer = content.player;
      if (panning === null) pan = returnPan(pan, now - lastPan, playerMoves);
      const scene = projectMinimap({
        size, range: current()!.range, direction: content.direction, player: content.player, pan,
        agents: content.agents, targetId: content.targetId, objective: content.objective, route: content.route, quests: content.quests, ranges: content.ranges, theme: content.theme,
        ground, shape: content.shape, letters: content.letters, markSize: content.markSize, escape: content.escape, returnPlace: content.returnPlace, marks: content.marks,
      });
      if (scene === null) { hide(); return; }
      const dpr = view.devicePixelRatio;
      const pixels = Math.max(1, Math.round(size * dpr));
      if (canvas.width !== pixels) canvas.width = canvas.height = pixels;
      paintMinimap(context, scene, ground?.canvas ?? null, pixels / size, reducedMotion.matches ? null : now);
      root.hidden = false;
      delete root.dataset.covered;
    },
    dispose() {
      if (disposed) return;
      hide();
      disposed = true;
      view.clearTimeout(wheelTimer);
      view.removeEventListener("keydown", cancelOnEscape, true);
      view.removeEventListener("blur", cancelDrag);
      view.removeEventListener("wheel", zoom, true);
      for (const [name, listener] of pointerListeners) view.removeEventListener(name, listener, true);
      view.removeEventListener("contextmenu", keepMenu, true);
      surface.dispose();
      root.remove();
    },
  });
}
