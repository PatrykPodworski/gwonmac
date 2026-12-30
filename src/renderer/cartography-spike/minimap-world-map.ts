/**
 * Decides when the World Map covers the minimap.
 *
 * The game marks the World Map as open only after its fade of 0.3 seconds. Its
 * window is new each time and sends events from the first moment, so a new
 * window number shows the start of the fade.
 */
type WorldMapWindow = Readonly<{ sequence: number | null; visible: number | null; frameId: number | null }>;

/** A window that is still not open after this time was closed during its fade. */
const LONGEST_FADE_MS = 500;

export function createWorldMapFade() {
  let lastFrame: number | null = null;
  let openedAt = -Infinity;
  return Object.freeze({
    /** True from the start of the opening fade to the start of the closing fade. */
    update({ sequence, visible, frameId }: WorldMapWindow, now: number): boolean {
      if (sequence === null || visible === null || frameId === null) return false;
      if (lastFrame !== null && frameId !== lastFrame) openedAt = now;
      lastFrame = frameId;
      if (visible === 1) {
        openedAt = -Infinity;
        return true;
      }
      return now - openedAt < LONGEST_FADE_MS;
    },
  });
}
