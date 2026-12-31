/**
 * Owns the saved minimap choices: rotation, shape, visible range, and placement.
 * Main, launcher, and game renderer share these bounds and defaults.
 */
import { isCornerPosition, type CornerPosition } from "./corner-position.js";

export const MINIMAP_ROTATIONS = ["camera", "north"] as const;
export type MinimapRotation = (typeof MINIMAP_ROTATIONS)[number];

export const MINIMAP_SHAPES = ["circle", "square"] as const;
export type MinimapShape = (typeof MINIMAP_SHAPES)[number];

/** Radius of the visible area in world units. The native Compass shows 5,000. */
export const MINIMAP_RANGE_MIN = 1_500;
export const MINIMAP_RANGE_MAX = 25_000;
export const DEFAULT_MINIMAP_RANGE = 5_000;

/** Size of the character marks in percent. */
export const MINIMAP_MARK_SIZE_MIN = 50;
export const MINIMAP_MARK_SIZE_MAX = 300;
export const DEFAULT_MINIMAP_MARK_SIZE = 100;

export const MINIMAP_SIZE_MIN = 160;
export const MINIMAP_SIZE_MAX = 800;

/** `locked` lets every click through to the game. */
export type MinimapPlacement = CornerPosition & Readonly<{ size: number; locked: boolean }>;
export const DEFAULT_MINIMAP_PLACEMENT: MinimapPlacement = Object.freeze({
  corner: "top-right", x: 8, y: 8, size: 320, locked: true,
});

export function isMinimapRotation(value: unknown): value is MinimapRotation {
  return MINIMAP_ROTATIONS.includes(value as MinimapRotation);
}

export function isMinimapShape(value: unknown): value is MinimapShape {
  return MINIMAP_SHAPES.includes(value as MinimapShape);
}

export function isMinimapPlacement(value: unknown): value is MinimapPlacement {
  if (!isCornerPosition(value) || Object.keys(value).sort().join(",") !== "corner,locked,size,x,y") return false;
  const { x, y, size, locked } = value as Partial<MinimapPlacement>;
  return Number(x) <= 32_768 && Number(y) <= 32_768
    && Number.isInteger(size) && Number(size) >= MINIMAP_SIZE_MIN && Number(size) <= MINIMAP_SIZE_MAX
    && typeof locked === "boolean";
}
