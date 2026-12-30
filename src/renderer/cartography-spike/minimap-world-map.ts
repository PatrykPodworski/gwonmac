/**
 * Decides how far the World Map covers the minimap.
 *
 * The game marks the World Map as open only after its fade of 0.3 seconds. Its
 * window is new each time and sends events from the first moment, so a new
 * window number shows the start of the fade. The game pauses for about 130 ms
 * while it opens the map. The clock decides, so the pause does not delay the fade.
 */
type WorldMapWindow = Readonly<{ sequence: number | null; visible: number | null; frameId: number | null }>;

/** The map is complete after about 280 ms, so the minimap is gone a little earlier. */
const COVER_MS = 200;
/** A window that is still not open after this time was closed during its fade. */
const LONGEST_FADE_MS = 500;

export function createWorldMapFade() {
  let lastFrame: number | null = null;
  let openedAt: number | null = null;
  let wasOpen = false;
  return Object.freeze({
    /** From 0, not covered, to 1, fully covered. It goes back to 0 at the start of the closing fade. */
    update({ sequence, visible, frameId }: WorldMapWindow, now: number): number {
      if (sequence === null || visible === null || frameId === null) return 0;
      if (lastFrame !== null && frameId !== lastFrame) openedAt = now;
      lastFrame = frameId;
      const open = visible === 1;
      if (!open && (wasOpen || (openedAt !== null && now - openedAt >= LONGEST_FADE_MS))) openedAt = null;
      wasOpen = open;
      return openedAt === null ? Number(open) : Math.min(1, (now - openedAt) / COVER_MS);
    },
  });
}
