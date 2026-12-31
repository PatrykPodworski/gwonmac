/**
 * Decides how far the World Map covers the minimap.
 *
 * The game marks the World Map as open only after its fade of 0.3 seconds. The
 * sequence counts the events of its window, which gets none while it is closed,
 * so the first event shows the start of the fade. The window number does not:
 * the game can use the same number again. The game pauses for about 130 ms
 * while it opens the map. The clock decides, so the pause does not delay the fade.
 */
type WorldMapWindow = Readonly<{ sequence: number | null; visible: number | null; frameId: number | null }>;

/** The map is complete after about 280 ms, so the minimap is gone a little earlier. */
const COVER_MS = 200;
/** Longer than a fade. A map that is still not open then was closed during its fade. */
const LONGEST_FADE_MS = 500;

export function createWorldMapFade() {
  let last: Readonly<{ sequence: number; frameId: number }> | null = null;
  let openedAt: number | null = null;
  /** The window still gets events during its closing fade. They do not open the map. */
  let closedAt = -Infinity;
  let wasOpen = false;
  return Object.freeze({
    /** From 0, not covered, to 1, fully covered. It goes back to 0 at the start of the closing fade. */
    update({ sequence, visible, frameId }: WorldMapWindow, now: number): number {
      if (sequence === null || visible === null || frameId === null) return 0;
      const open = visible === 1;
      if (!open && (wasOpen || (openedAt !== null && now - openedAt >= LONGEST_FADE_MS))) {
        openedAt = null;
        closedAt = now;
      } else if (last !== null && openedAt === null && !open && (frameId !== last.frameId
        || (sequence !== last.sequence && now - closedAt >= LONGEST_FADE_MS))) openedAt = now;
      last = { sequence, frameId };
      wasOpen = open;
      return openedAt === null ? Number(open) : Math.min(1, (now - openedAt) / COVER_MS);
    },
  });
}
