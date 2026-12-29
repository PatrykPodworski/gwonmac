/**
 * Owns the two certified minimap commands of one Tools generation: select a
 * target, and keep the game Compass hidden while the minimap replaces it.
 * Requests wait in the game's mailbox; an occupied mailbox is tried again.
 */
let active: { enabled: boolean; select(agentId: number): number } | null = null;

/** False when the commands are off or another command is still waiting. */
export function selectMinimapTarget(agentId: number): boolean {
  return active !== null && active.enabled && active.select(agentId) === 1;
}

export function installMinimapActions(exports: WebAssembly.Exports) {
  const configure = exports.enhancement_configure_minimap;
  const select = exports.enhancement_select_target;
  const show = exports.enhancement_show_compass;
  if (typeof configure !== "function" || typeof select !== "function" || typeof show !== "function") {
    throw new Error("The certified minimap commands are unavailable.");
  }
  const commands: NonNullable<typeof active> = { enabled: false, select: (agentId) => Number(select(agentId)) };
  configure(0);
  active = commands;
  let wanted = false;
  /** The last accepted request; null when turning the commands off can have dropped a hide. */
  let hidden: boolean | null = false;
  const poll = () => {
    if (wanted === hidden || (wanted && !commands.enabled)) return;
    if (Number(show(wanted ? 0 : 1)) === 1) hidden = wanted;
  };
  return Object.freeze({
    /** `hideCompass` is null while the area is unknown, so a map load does not flash the Compass. */
    update(enabled: boolean, hideCompass: boolean | null) {
      if (!enabled && commands.enabled && hidden === true) hidden = null;
      commands.enabled = enabled;
      configure(enabled ? 1 : 0);
      if (hideCompass !== null) wanted = hideCompass;
      poll();
    },
    poll,
    dispose() {
      wanted = false;
      poll();
      commands.enabled = false;
      configure(0);
      if (active === commands) active = null;
    },
  });
}
