/** The height that ends `gap` above the bottom of the room a page scrolls in, for an area at `areaTop` in that room's content, with `below` under it. */
export const fitGraphHeight = (room: number, areaTop: number, below: number, gap: number, least: number): number =>
  Math.max(least, Math.floor(room - areaTop - below - gap));

const scrollerOf = (element: HTMLElement): HTMLElement | null => {
  for (let parent = element.parentElement; parent !== null; parent = parent.parentElement) {
    const { overflowY } = getComputedStyle(parent);
    if (overflowY === 'auto' || overflowY === 'scroll') {
      return parent;
    }
  }
  return null;
};

/**
 * The height an area gets to fill the screen from its top, as if its page were scrolled to the
 * start: the page scrolls inside a container, so the area's position on screen alone would lend it
 * the height the container has already scrolled past.
 */
export const measureFitHeight = (area: HTMLElement, below: number, gap: number, least: number): number => {
  const scroller = scrollerOf(area);
  const areaBox = area.getBoundingClientRect();
  if (scroller === null) {
    return fitGraphHeight(window.innerHeight, areaBox.top + window.scrollY, below, gap, least);
  }
  const areaTop = areaBox.top - scroller.getBoundingClientRect().top - scroller.clientTop + scroller.scrollTop;
  return fitGraphHeight(scroller.clientHeight, areaTop, below, gap, least);
};
