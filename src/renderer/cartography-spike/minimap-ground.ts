/**
 * Draws the walkable ground of one map from its pathing trapezoids, in world
 * units, so slanted walls stay straight at every zoom.
 *
 * Drawing the trapezoids themselves follows GWToolbox++ `PmapRenderer.cpp`
 * under its MIT License. See THIRD-PARTY-NOTICES.md.
 */
const VALUES = 6;
const FINEST_UNITS_PER_PIXEL = 8;
const MAX_PIXELS = 8_000_000;

export type MinimapGroundPlace = Readonly<{
  /** World position of the image's top left corner. World Y grows upward. */
  left: number;
  top: number;
  unitsPerPixel: number;
}>;
export type MinimapGround = MinimapGroundPlace & Readonly<{ canvas: HTMLCanvasElement }>;
type Point = readonly [number, number];
type GroundPlan = MinimapGroundPlace & Readonly<{ width: number; height: number; outlines: readonly (readonly Point[])[] }>;

/** `corners` holds top left, top right, top, bottom left, bottom right and bottom. */
export function planMinimapGround(corners: Float32Array): GroundPlan | null {
  if (corners.length === 0 || corners.length % VALUES !== 0 || !corners.every(Number.isFinite)) return null;
  let left = Infinity;
  let right = -Infinity;
  let top = -Infinity;
  let bottom = Infinity;
  for (let at = 0; at < corners.length; at += VALUES) {
    left = Math.min(left, corners[at]!, corners[at + 3]!);
    right = Math.max(right, corners[at + 1]!, corners[at + 4]!);
    top = Math.max(top, corners[at + 2]!, corners[at + 5]!);
    bottom = Math.min(bottom, corners[at + 2]!, corners[at + 5]!);
  }
  if (right <= left || top <= bottom) return null;
  const unitsPerPixel = Math.max(FINEST_UNITS_PER_PIXEL, Math.sqrt((right - left) * (top - bottom) / MAX_PIXELS));
  const point = (x: number, y: number): Point => [(x - left) / unitsPerPixel, (top - y) / unitsPerPixel];
  const outlines: (readonly Point[])[] = [];
  for (let at = 0; at < corners.length; at += VALUES) {
    const [topLeft, topRight, upper, bottomLeft, bottomRight, lower] = corners.subarray(at, at + VALUES) as unknown as
      readonly [number, number, number, number, number, number];
    outlines.push([point(topLeft, upper), point(topRight, upper), point(bottomRight, lower), point(bottomLeft, lower)]);
  }
  return {
    left, top, unitsPerPixel, outlines,
    width: Math.ceil((right - left) / unitsPerPixel), height: Math.ceil((top - bottom) / unitsPerPixel),
  };
}

export function createMinimapGround(document: Document, corners: Float32Array, color: string): MinimapGround | null {
  const plan = planMinimapGround(corners);
  if (plan === null) return null;
  const canvas = document.createElement("canvas");
  canvas.width = plan.width;
  canvas.height = plan.height;
  const context = canvas.getContext("2d");
  if (context === null) return null;
  // One path, so two trapezoids that share a side show no seam.
  context.beginPath();
  for (const outline of plan.outlines) {
    outline.forEach(([x, y], index) => { if (index === 0) context.moveTo(x, y); else context.lineTo(x, y); });
    context.closePath();
  }
  context.fillStyle = color;
  context.fill();
  return Object.freeze({ canvas, left: plan.left, top: plan.top, unitsPerPixel: plan.unitsPerPixel });
}
