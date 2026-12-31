/** Whether the player folded the Inventory filters away at the normal Hub size. */

const STORAGE_KEY = "gwonmac.tools.inventory-filters-folded.v1";

export function loadFiltersFolded(): boolean {
  try { return window.localStorage.getItem(STORAGE_KEY) === "true"; }
  catch { return false; }
}

export function saveFiltersFolded(folded: boolean): void {
  try { window.localStorage.setItem(STORAGE_KEY, String(folded)); }
  catch { /* A denied storage keeps the choice until the page closes. */ }
}
