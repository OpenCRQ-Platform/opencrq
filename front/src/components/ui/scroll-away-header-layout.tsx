import type { FunctionComponent, ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '../../utils/cn';
import { endRowsPageChange, isRowsPageChange } from './rows-page-change';

/**
 * Scroll range the rows must keep once the header is gone. The height the header frees goes to the
 * rows' scroller: with less range than that, the scroller would clamp them back to the top and the
 * header would return under the reader's wheel.
 */
const KEPT_SCROLL_RANGE_PX = 24;
/**
 * Upward wheel the reader adds, with the rows already at their top, before the header returns:
 * reaching the first row is not asking for the header back.
 */
const PULL_TO_RETURN_PX = 200;
/** A wheel still turning as the rows reach their top ends that scroll, and is no pull yet. */
const PULL_GRACE_MS = 250;
/** Pulls further apart than this are separate gestures, which do not add up. */
const PULL_IDLE_MS = 800;
const TOUCH_PULL_PX = 64;
// eslint-disable-next-line lingui/no-unlocalized-strings -- key names, not copy
const RETURN_KEYS = new Set(['ArrowUp', 'PageUp', 'Home']);
/** A wheel reporting lines (Firefox with a mouse) scrolls about this much per line. */
const WHEEL_LINE_PX = 40;
/** How long a search that found no scroller holds, so a wheel over a short list does not walk it per event. */
const NO_SCROLLER_HOLD_MS = 500;

const scrollsVertically = (element: HTMLElement): boolean => {
  if (element.scrollHeight - element.clientHeight <= 1) {
    return false;
  }
  const { overflowY } = getComputedStyle(element);
  return overflowY === 'auto' || overflowY === 'scroll';
};

const hasScrollingAncestor = (element: HTMLElement): boolean => {
  for (let ancestor = element.parentElement; ancestor !== null; ancestor = ancestor.parentElement) {
    if (scrollsVertically(ancestor)) {
      return true;
    }
  }
  return false;
};

const wheelPixels = (event: WheelEvent, rows: HTMLElement): number => {
  if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) {
    return event.deltaY * WHEEL_LINE_PX;
  }
  return event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? event.deltaY * rows.clientHeight : event.deltaY;
};

interface ScrollAwayHeaderLayoutProps {
  /** What sits above the list: figures read on arrival, which leave once the rows are scrolled. */
  header?: ReactNode,
  /**
   * The list, given the height left: its tabs if any, then a `DataPageLayout` with `fillHeight`,
   * whose rows scroll under its own toolbar and column headers.
   */
  children: ReactNode,
}

/**
 * A list page under a header. The header leaves as soon as the rows are scrolled, so the list never
 * shares a short page with figures already read. It returns when the reader, back at the first row,
 * keeps going up: a further wheel, key or drag. A wheel over the header, the tabs or the toolbar
 * scrolls the rows too. The parent is a flex column with a bounded height, as a list page's root is.
 */
export const ScrollAwayHeaderLayout: FunctionComponent<ScrollAwayHeaderLayoutProps> = ({ header, children }) => {
  const [away, setAway] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    const list = listRef.current;
    if (root === null || list === null) {
      return undefined;
    }
    let isAway = false;
    let scroller: HTMLElement | null = null;
    let noScrollerUntil = 0;
    let atTopSince = 0;
    let pulled = 0;
    let lastPullAt = 0;
    let touchStartY: number | null = null;

    const set = (next: boolean): void => {
      if (next !== isAway) {
        isAway = next;
        setAway(next);
      }
    };

    // The rows' scroller belongs to the table, which mounts and remounts it with its loading and
    // empty states: it is read from each scroll event rather than held.
    const onScroll = (event: Event): void => {
      const { target } = event;
      if (!(target instanceof HTMLElement)) {
        return;
      }
      const range = target.scrollHeight - target.clientHeight;
      const isTracked = target === scroller;
      // A scroller inside the rows' own (an unfolded row), or one that only scrolls sideways.
      if (!isTracked && (range <= 0 || (scroller?.isConnected === true && scroller.contains(target)))) {
        return;
      }
      const wasAtTop = isTracked && atTopSince !== 0;
      scroller = target;
      if (target.scrollTop > 0) {
        atTopSince = 0;
        pulled = 0;
      } else if (!wasAtTop) {
        atTopSince = performance.now();
      }
      if (!isAway) {
        const freed = headerRef.current?.offsetHeight ?? 0;
        set(target.scrollTop > 0 && range - freed > KEPT_SCROLL_RANGE_PX);
      }
    };

    const rowsScroller = (): HTMLElement | null => {
      if (scroller?.isConnected === true) {
        return scroller;
      }
      scroller = null;
      if (performance.now() < noScrollerUntil) {
        return null;
      }
      for (const candidate of list.querySelectorAll('div')) {
        if (scrollsVertically(candidate)) {
          scroller = candidate;
          return candidate;
        }
      }
      noScrollerUntil = performance.now() + NO_SCROLLER_HOLD_MS;
      return null;
    };

    // The rows are the page's one scroller, so a wheel anywhere on the page is theirs: over the
    // header, which may leave them a few rows on a short viewport, as over the toolbar.
    const onWheel = (event: WheelEvent): void => {
      if (event.ctrlKey || event.deltaY === 0 || Math.abs(event.deltaX) > Math.abs(event.deltaY) || hasScrollingAncestor(root)) {
        return;
      }
      const rows = rowsScroller();
      if (rows === null) {
        return;
      }
      if (event.deltaY < 0 && rows.scrollTop <= 0) {
        const now = performance.now();
        if (!isAway || now - atTopSince < PULL_GRACE_MS) {
          return;
        }
        if (now - lastPullAt > PULL_IDLE_MS) {
          pulled = 0;
        }
        lastPullAt = now;
        pulled -= wheelPixels(event, rows);
        if (pulled >= PULL_TO_RETURN_PX) {
          pulled = 0;
          set(false);
        }
        return;
      }
      if (!(event.target instanceof Node && rows.contains(event.target))) {
        rows.scrollTop += wheelPixels(event, rows);
      }
    };

    // The key that brings the rows to their top is pressed while they are still scrolled, so only
    // the next one finds them there.
    const onKeyDown = (event: KeyboardEvent): void => {
      const { target } = event;
      if (!isAway || !RETURN_KEYS.has(event.key) || scroller?.isConnected !== true || scroller.scrollTop > 0) {
        return;
      }
      if (target === document.body || (target instanceof Node && scroller.contains(target))) {
        set(false);
      }
    };

    const onTouchStart = (event: TouchEvent): void => {
      const touch = event.touches.item(0);
      touchStartY = isAway && touch !== null && scroller?.isConnected === true && scroller.scrollTop <= 0 ? touch.clientY : null;
    };
    const onTouchMove = (event: TouchEvent): void => {
      const touch = event.touches.item(0);
      if (touchStartY !== null && touch !== null && touch.clientY - touchStartY > TOUCH_PULL_PX) {
        touchStartY = null;
        set(false);
      }
    };

    // Rows remounted, narrowed until they fit, or given a taller viewport fire no scroll event to
    // say there is nothing left to scroll. Another page of the same list is the exception: the
    // header returning over a short last page would move the pager from under the pointer.
    const returnIfRowsFit = (): void => {
      if (!isAway) {
        return;
      }
      if (scroller === null || !scroller.isConnected) {
        scroller = null;
        set(false);
      } else if (scroller.scrollHeight <= scroller.clientHeight && !isRowsPageChange(scroller)) {
        set(false);
      }
    };
    const mutations = new MutationObserver(returnIfRowsFit);
    const resizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(returnIfRowsFit);

    // The pager's own press comes before its page change, so any press seen here is the reader
    // moving on to something else.
    const onPress = (): void => {
      if (scroller !== null) {
        endRowsPageChange(scroller);
      }
    };

    list.addEventListener('scroll', onScroll, { capture: true, passive: true });
    root.addEventListener('wheel', onWheel, { passive: true });
    root.addEventListener('touchstart', onTouchStart, { passive: true });
    root.addEventListener('touchmove', onTouchMove, { passive: true });
    root.addEventListener('pointerdown', onPress, { capture: true, passive: true });
    root.addEventListener('keydown', onPress, { capture: true });
    document.addEventListener('keydown', onKeyDown);
    mutations.observe(list, { childList: true, subtree: true });
    resizes?.observe(list);
    return () => {
      list.removeEventListener('scroll', onScroll, { capture: true });
      root.removeEventListener('wheel', onWheel);
      root.removeEventListener('touchstart', onTouchStart);
      root.removeEventListener('touchmove', onTouchMove);
      root.removeEventListener('pointerdown', onPress, { capture: true });
      root.removeEventListener('keydown', onPress, { capture: true });
      document.removeEventListener('keydown', onKeyDown);
      mutations.disconnect();
      resizes?.disconnect();
    };
  }, []);

  const hasHeader = header !== undefined && header !== null && header !== false;

  return (
    <div ref={rootRef} className="flex min-h-0 flex-1 flex-col">
      {hasHeader && (
        <div
          data-testid="scroll-away-header"
          className={cn(
            'grid shrink-0 transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none',
            away ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr]',
          )}
          inert={away}
        >
          {/* The clip needed to fold the header would cut the focus rings at its edges, hence the room around it. */}
          <div className="-mx-1 -mt-1 min-h-0 overflow-hidden px-1 pt-1">
            <div ref={headerRef} className="pb-5">{header}</div>
          </div>
        </div>
      )}
      <div ref={listRef} className="flex min-h-0 flex-1 flex-col gap-5">{children}</div>
    </div>
  );
};
