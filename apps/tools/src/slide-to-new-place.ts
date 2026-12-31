/**
 * Moves an element from where it is now to where a layout change puts it, by
 * transform only. While it moves down it stays taller by that distance, so no
 * gap shows below it; the parent clips what is outside.
 */
export async function slideToNewPlace(element: HTMLElement, change: () => Promise<void>, durationMs: number): Promise<void> {
  const from = element.getBoundingClientRect().top;
  for (const running of element.getAnimations()) running.cancel();
  element.style.marginBlockEnd = "";
  await change();
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const distance = from - element.getBoundingClientRect().top;
  if (distance === 0) return;
  if (distance < 0) element.style.marginBlockEnd = `${distance}px`;
  const easing = getComputedStyle(element).getPropertyValue("--ui-ease-out");
  const slide = element.animate([{ transform: `translateY(${distance}px)` }, { transform: "none" }], { duration: durationMs, easing });
  slide.onfinish = () => { element.style.marginBlockEnd = ""; };
}
