/**
 * Paints one projected minimap scene. It owns shapes, shading and draw order,
 * and keeps no state between frames.
 *
 * Outlines, shading and the moving quest marker follow GWToolbox++
 * `AgentRenderer.cpp`, `SymbolsRenderer.cpp` and `PmapRenderer.cpp` under its
 * MIT License. See THIRD-PARTY-NOTICES.md.
 */
import type { MinimapDot, MinimapScene } from "./minimap-scene.js";

const BACKDROP = "rgb(0 0 0 / 20%)";
const GROUND_SHADOW = "#120808";
/** The pale disc of the game's own Compass. */
const AGGRO_FILL = "#e6ebe638";
const AGGRO_EDGE = "#e6ebe690";
const TARGET = "#ffff00";
const QUEST = "#22ef22";
const OTHER_QUEST = "#006400";
const NORTH = "#ff8000";
const CROSS = "#881188";
/** Share of a color channel that shading adds in the middle and takes at the edge. */
const SHADE = 0x1e;

type Outline = readonly (readonly [number, number])[];
const starOutline = (inner: number, outer: number): Outline => Array.from({ length: 16 }, (_, index) => {
  const reach = index % 2 === 0 ? inner : outer;
  return [Math.cos(index * Math.PI / 8) * reach, Math.sin(index * Math.PI / 8) * reach];
});
/** Unit outlines that look to the right. */
const OUTLINES: Readonly<Record<MinimapDot["shape"], Outline>> = Object.freeze({
  tear: [[1.8, 0], [0.7, 0.7], [0, 1], [-0.7, 0.7], [-1, 0], [-0.7, -0.7], [0, -1], [0.7, -0.7]],
  star: starOutline(1, 1.5),
  square: [[1, -1], [1, 1], [-1, 1], [-1, -1]],
});
/** Marker outlines in shares of the minimap radius. They point up. */
const QUEST_STAR = starOutline(0.03, 0.06);
const QUEST_ARROW: Outline = [[0, -0.05], [0.05, 0.05], [0, 0.025], [-0.05, 0.05]];
const NORTH_ARROW: Outline = [[0, 0], [0.05, 0.1], [0, 0.075], [-0.05, 0.1]];

function trace(context: CanvasRenderingContext2D, outline: Outline): void {
  context.beginPath();
  for (const [x, y] of outline) context.lineTo(x, y);
  context.closePath();
}

/** `color` is `#rrggbb` with an optional alpha byte. */
function shaded(color: string, amount: number): string {
  const channels = [1, 3, 5].map((at) =>
    Math.min(255, Math.max(0, Number.parseInt(color.slice(at, at + 2), 16) + amount)).toString(16).padStart(2, "0"));
  return `#${channels.join("")}${color.slice(7)}`;
}

/** `now` drives the quest marker; `null` keeps it still. */
export function paintMinimap(
  context: CanvasRenderingContext2D, scene: MinimapScene, ground: HTMLCanvasElement | null, dpr: number, now: number | null,
): void {
  const { center, radius } = scene;
  const circle = (x: number, y: number, size: number) => {
    context.beginPath();
    context.arc(x, y, size, 0, Math.PI * 2);
  };
  const at = (x: number, y: number, angle: number, scale: number, draw: () => void) => {
    context.save();
    context.translate(x, y);
    context.rotate(angle);
    context.scale(scale, scale);
    draw();
    context.restore();
  };
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.clearRect(0, 0, center * 2, center * 2);
  const outline = () => {
    if (scene.shape === "circle") { circle(center, center, radius - 1); return; }
    context.beginPath();
    context.rect(1, 1, radius * 2 - 2, radius * 2 - 2);
  };
  context.save();
  outline();
  context.clip();
  context.fillStyle = BACKDROP;
  context.fillRect(0, 0, center * 2, center * 2);
  if (ground !== null && scene.ground !== null) {
    const { a, b, c, d, e, f } = scene.ground;
    context.save();
    context.transform(a, b, c, d, e, f);
    context.imageSmoothingQuality = "high";
    // Shadow offsets ignore the transform, so they are in canvas pixels.
    context.shadowColor = GROUND_SHADOW;
    context.shadowOffsetY = radius * 0.02 * dpr;
    context.drawImage(ground, 0, 0);
    context.restore();
  }
  circle(scene.aggro.x, scene.aggro.y, scene.aggro.radius);
  context.fillStyle = AGGRO_FILL;
  context.fill();
  context.lineWidth = 1.5;
  context.strokeStyle = AGGRO_EDGE;
  context.stroke();
  for (const ring of scene.rings) {
    context.globalAlpha = ring.opacity;
    context.strokeStyle = ring.color;
    circle(ring.x, ring.y, ring.radius);
    context.stroke();
  }
  for (const { x1, y1, x2, y2, color, opacity } of scene.lines) {
    context.globalAlpha = opacity;
    context.strokeStyle = color;
    context.beginPath();
    context.moveTo(x1, y1);
    context.lineTo(x2, y2);
    context.stroke();
  }
  context.globalAlpha = 1;
  paintMarker(NORTH, () => at(scene.north.x, scene.north.y, scene.north.angle, radius, () => trace(context, NORTH_ARROW)));

  for (const area of scene.areas) {
    const fill = context.createRadialGradient(area.x, area.y, 0, area.x, area.y, area.radius);
    fill.addColorStop(0, `${area.color}00`);
    fill.addColorStop(1, `${area.color}32`);
    context.fillStyle = fill;
    circle(area.x, area.y, area.radius);
    context.fill();
  }

  if (scene.route.length > 1) {
    context.beginPath();
    for (const { x, y } of scene.route) context.lineTo(x, y);
    context.strokeStyle = QUEST;
    context.lineWidth = 2;
    context.lineJoin = "round";
    context.stroke();
  }

  // A gradient follows the transform, so one unit gradient serves every dot of a color.
  const fills = new Map<string, CanvasGradient>();
  const fillOf = (color: string) => {
    let fill = fills.get(color);
    if (fill === undefined) {
      fill = context.createRadialGradient(0, 0, 0, 0, 0, 1);
      fill.addColorStop(0, shaded(color, SHADE));
      fill.addColorStop(1, shaded(color, -SHADE));
      fills.set(color, fill);
    }
    return fill;
  };
  for (const dot of scene.dots) {
    const shape = OUTLINES[dot.shape];
    if (dot.target) {
      at(dot.x, dot.y, dot.angle, Math.max(dot.radius * 1.5, dot.radius + 2), () => {
        trace(context, shape);
        context.fillStyle = TARGET;
        context.fill();
      });
    }
    at(dot.x, dot.y, dot.angle, dot.radius, () => {
      trace(context, shape);
      context.fillStyle = fillOf(dot.color);
      context.fill();
    });
  }

  const paintQuest = ({ x, y, angle }: NonNullable<MinimapScene["objective"]>, color: string) => {
    // The marker grows and shrinks by 30% about every two seconds, and the star turns.
    const phase = now === null ? 0 : now * 0.003;
    const size = radius * (1 + Math.sin(phase) * 0.3);
    paintMarker(color, () => at(x, y, angle ?? phase / 5, size, () => trace(context, angle === null ? QUEST_STAR : QUEST_ARROW)));
  };
  for (const quest of scene.quests) paintQuest(quest, OTHER_QUEST);
  if (scene.objective !== null) paintQuest(scene.objective, QUEST);
  context.lineWidth = 2;
  for (const { x, y, size, reach, wave, color } of scene.pings) {
    context.fillStyle = `${color}68`;
    circle(x, y, size);
    context.fill();
    context.strokeStyle = color;
    context.globalAlpha = now === null ? 1 : 1 - wave;
    circle(x, y, Math.max(size, reach * (now === null ? 0.5 : wave)));
    context.stroke();
  }
  context.globalAlpha = 1;
  context.font = "bold 13px sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  for (const { text, x, y } of scene.letters) {
    context.fillStyle = "#000000";
    context.fillText(text, x + 1, y + 1);
    context.fillStyle = "#ffffff";
    context.fillText(text, x, y);
  }
  if (scene.cross !== null) {
    context.beginPath();
    context.moveTo(center - scene.cross, center);
    context.lineTo(center + scene.cross, center);
    context.moveTo(center, center - scene.cross);
    context.lineTo(center, center + scene.cross);
    context.strokeStyle = CROSS;
    context.lineWidth = 1.5;
    context.stroke();
  }
  context.restore();
  outline();
  context.strokeStyle = "#a08d5c";
  context.lineWidth = 2;
  context.stroke();

  function paintMarker(color: string, draw: () => void): void {
    draw();
    context.fillStyle = color;
    context.fill();
    context.strokeStyle = "#000000";
    context.lineWidth = 1;
    context.stroke();
  }
}
