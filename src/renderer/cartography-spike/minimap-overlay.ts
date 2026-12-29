/**
 * Owns the minimap window: its drawing, saved box, and positioning mode.
 * A locked minimap passes every click to the game and keeps only the scroll
 * wheel, for zoom. Geometry lives in the scene.
 */
import { captureCornerPosition, restoreCornerPosition } from "../../shared/corner-position.js";
import type { CompassRangeTheme } from "../../shared/compass-ranges.js";
import {
  MINIMAP_RANGE_MAX,
  MINIMAP_RANGE_MIN,
  MINIMAP_SIZE_MAX,
  MINIMAP_SIZE_MIN,
  type MinimapPlacement,
} from "../../shared/minimap-settings.js";
import type { NearbyAgent } from "../companion-agent-snapshot.js";
import { createNonActivatingSurface } from "../non-activating-surface.js";
import type { CompassRangeSelection } from "./compass-range-layer.js";
import { projectMinimap, type MinimapDirection, type MinimapObjective, type MinimapScene } from "./minimap-scene.js";
import type { WalkableTerrainSurface } from "./walkable-terrain-surface.js";

const GROUND = "#6f7d70";
const BACKDROP = "rgb(11 15 14 / 78%)";
const WHEEL_SAVE_MS = 300;
/** Range change of one mouse-wheel step, which is 100 pixels of scroll. */
const WHEEL_ZOOM = 1.15;

export type MinimapChoices = Readonly<{ placement: MinimapPlacement; range: number }>;
export type MinimapContent = Readonly<{
  direction: MinimapDirection;
  player: Readonly<{ x: number; y: number }>;
  agents: readonly NearbyAgent[];
  targetId: number | null;
  objective: Readonly<{ x: number; y: number }> | null;
  ranges: readonly CompassRangeSelection[];
  theme: CompassRangeTheme;
  terrain: Readonly<{ surface: WalkableTerrainSurface; anchorX: number; anchorY: number }> | null;
}>;
export type MinimapOverlay = Readonly<{
  /** `null` content hides the window. */
  update(content: MinimapContent | null, saved: MinimapChoices): void;
  dispose(): void;
}>;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const sameChoices = (left: MinimapChoices, right: MinimapChoices) => left.range === right.range
  && left.placement.corner === right.placement.corner && left.placement.x === right.placement.x
  && left.placement.y === right.placement.y && left.placement.size === right.placement.size
  && left.placement.locked === right.placement.locked;

/** The walkable raster is a white mask, so it is tinted once per map. */
function tintGround(document: Document, surface: WalkableTerrainSurface): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = surface.canvas.width;
  canvas.height = surface.canvas.height;
  const context = canvas.getContext("2d");
  if (context !== null) {
    context.fillStyle = GROUND;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.globalCompositeOperation = "destination-in";
    context.drawImage(surface.canvas, 0, 0);
  }
  return canvas;
}

function paint(context: CanvasRenderingContext2D, scene: MinimapScene, ground: HTMLCanvasElement | null, dpr: number): void {
  const { center, radius } = scene;
  const circle = (x: number, y: number, size: number) => {
    context.beginPath();
    context.arc(x, y, size, 0, Math.PI * 2);
  };
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.clearRect(0, 0, center * 2, center * 2);
  context.save();
  circle(center, center, radius - 1);
  context.clip();
  context.fillStyle = BACKDROP;
  context.fillRect(0, 0, center * 2, center * 2);
  if (ground !== null && scene.terrain !== null) {
    const { a, b, c, d, e, f } = scene.terrain;
    context.save();
    context.globalAlpha = 0.85;
    context.transform(a, b, c, d, e, f);
    context.drawImage(ground, 0, 0);
    context.restore();
  }
  context.lineWidth = 1.5;
  for (const ring of scene.rings) {
    context.globalAlpha = ring.opacity;
    context.strokeStyle = ring.color;
    circle(center, center, ring.radius);
    context.stroke();
  }
  context.globalAlpha = 1;
  for (const dot of scene.dots) {
    circle(dot.x, dot.y, dot.radius);
    if (dot.hollow) {
      context.strokeStyle = dot.color;
      context.stroke();
    } else {
      context.fillStyle = dot.color;
      context.strokeStyle = "rgb(0 0 0 / 75%)";
      context.fill();
      context.stroke();
    }
  }
  for (const dot of scene.dots) {
    if (!dot.target) continue;
    circle(dot.x, dot.y, dot.radius + 3);
    context.strokeStyle = "#000000";
    context.lineWidth = 4;
    context.stroke();
    context.strokeStyle = "#ffe14d";
    context.lineWidth = 2;
    context.stroke();
  }
  circle(center, center, Math.min(6, Math.max(3.5, center / 32)));
  context.fillStyle = "#ffffff";
  context.strokeStyle = "#000000";
  context.lineWidth = 2;
  context.fill();
  context.stroke();
  if (scene.objective !== null) paintObjective(context, scene.objective, Math.min(11, Math.max(7, center / 18)));
  context.restore();
  circle(center, center, radius - 1);
  context.strokeStyle = "#a08d5c";
  context.lineWidth = 2;
  context.stroke();
}

function paintObjective(context: CanvasRenderingContext2D, objective: MinimapObjective, size: number): void {
  context.save();
  context.translate(objective.x, objective.y);
  context.beginPath();
  if (objective.angle === null) {
    for (let point = 0; point < 16; point += 1) {
      const reach = point % 2 === 0 ? size : size * 0.45;
      context.lineTo(Math.sin(point * Math.PI / 8) * reach, -Math.cos(point * Math.PI / 8) * reach);
    }
  } else {
    context.rotate(objective.angle);
    context.moveTo(0, -size);
    context.lineTo(size * 0.8, size * 0.8);
    context.lineTo(0, size * 0.35);
    context.lineTo(-size * 0.8, size * 0.8);
  }
  context.closePath();
  context.fillStyle = "#2ee64a";
  context.strokeStyle = "#000000";
  context.lineWidth = 1.5;
  context.fill();
  context.stroke();
  context.restore();
}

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
  let ground: HTMLCanvasElement | null = null;
  let groundSource: WalkableTerrainSurface | null = null;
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
  const zoomTo = (range: number) => change({ range: clamp(Math.round(range), MINIMAP_RANGE_MIN, MINIMAP_RANGE_MAX) });
  /** A locked minimap takes no pointer events, so the window finds the scrolls above it. */
  const zoom = (event: WheelEvent) => {
    const choices = current();
    if (root.hidden || choices === null || document.pointerLockElement !== null
      || !(event.target === gameCanvas || root.contains(event.target as Node))) return;
    const box = root.getBoundingClientRect();
    const radius = box.width / 2;
    if (Math.hypot(event.clientX - box.left - radius, event.clientY - box.top - radius) > radius) return;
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

  const hide = () => {
    endDrag(false);
    if (root.contains(document.activeElement)) surface.releaseKeyboard();
    root.hidden = true;
  };
  return Object.freeze({
    update(content, next) {
      if (disposed) return;
      saved = next;
      if (draft !== null && drag === null && saving === 0 && draftBase !== null && !sameChoices(next, draftBase)) {
        draft = null;
        draftBase = null;
      }
      const size = content === null ? null : layout();
      if (content === null || size === null || size <= 0 || context === null) { hide(); return; }
      const scene = projectMinimap({
        size, range: current()!.range, direction: content.direction, player: content.player,
        agents: content.agents, targetId: content.targetId, objective: content.objective, ranges: content.ranges, theme: content.theme,
        terrain: content.terrain === null ? null : {
          ...content.terrain.surface, anchorX: content.terrain.anchorX, anchorY: content.terrain.anchorY,
        },
      });
      if (scene === null) { hide(); return; }
      const source = content.terrain?.surface ?? null;
      if (source !== groundSource) {
        ground = source === null ? null : tintGround(document, source);
        groundSource = source;
      }
      const dpr = view.devicePixelRatio;
      const pixels = Math.max(1, Math.round(size * dpr));
      if (canvas.width !== pixels) canvas.width = canvas.height = pixels;
      paint(context, scene, ground, pixels / size);
      root.hidden = false;
    },
    dispose() {
      if (disposed) return;
      hide();
      disposed = true;
      view.clearTimeout(wheelTimer);
      view.removeEventListener("keydown", cancelOnEscape, true);
      view.removeEventListener("blur", cancelDrag);
      view.removeEventListener("wheel", zoom, true);
      surface.dispose();
      root.remove();
    },
  });
}
