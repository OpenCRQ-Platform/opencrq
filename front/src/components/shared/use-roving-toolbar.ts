import type { FocusEvent, KeyboardEvent, RefObject } from 'react';
import { useEffect, useRef } from 'react';
import { isTypingTarget, toolbarIndexAfter, toolbarTabStop } from './column-graph-keyboard';

// eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS selector, not copy
const CONTROLS = 'button, input, [role="switch"]';

/** A control is reached when drawn and not natively disabled: an `aria-disabled` one keeps its stop, so its tooltip says why. */
const controlsOf = (root: HTMLElement): Array<HTMLElement> => [...root.querySelectorAll<HTMLElement>(CONTROLS)]
  .filter((control) => !(control instanceof HTMLButtonElement && control.disabled) && control.closest('[aria-hidden="true"]') === null);

/**
 * One tab stop for a toolbar, the arrows, Home and End moving between its controls, and Tab leaving
 * from the last one used (WAI-ARIA toolbar pattern). The controls are read from the document, so
 * those a child component renders take part.
 */
export const useRovingToolbar = (ref: RefObject<HTMLElement | null>, orientation: 'horizontal' | 'vertical'): {
  onFocus: (event: FocusEvent<HTMLElement>) => void,
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void,
} => {
  const activeRef = useRef<HTMLElement | null>(null);

  const applyTabStops = (root: HTMLElement): void => {
    const controls = controlsOf(root);
    const index = toolbarTabStop(activeRef.current === null ? -1 : controls.indexOf(activeRef.current), controls.length);
    // A modal hides the whole toolbar from the tree while it is open: no control is reachable, and the stops wait for it to close.
    if (index === null) {
      return;
    }
    activeRef.current = controls[index];
    for (const control of root.querySelectorAll<HTMLElement>(CONTROLS)) {
      const stop = control === activeRef.current ? '0' : '-1';
      if (control.getAttribute('tabindex') !== stop) {
        control.setAttribute('tabindex', stop);
      }
    }
  };

  useEffect(() => {
    const root = ref.current;
    if (root === null) {
      return;
    }
    applyTabStops(root);
    // Neither a modal closing nor a control a child draws on its own goes through this component's render.
    const observer = new MutationObserver(() => applyTabStops(root));
    observer.observe(root, { childList: true, subtree: true });
    observer.observe(document.body, { attributes: true, attributeFilter: ['aria-hidden'], subtree: true });
    return () => observer.disconnect();
  });

  const onFocus = (event: FocusEvent<HTMLElement>): void => {
    const root = ref.current;
    if (root !== null && event.target instanceof HTMLElement && controlsOf(root).includes(event.target)) {
      activeRef.current = event.target;
      applyTabStops(root);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    const root = ref.current;
    // The other axis is left to the control, a menu trigger opening its menu on the arrow down.
    // eslint-disable-next-line lingui/no-unlocalized-strings -- key names, not copy
    const across = orientation === 'horizontal' ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
    // A field keeps the arrows, Home and End for its caret: Tab leaves it.
    if (root === null || event.defaultPrevented || isTypingTarget(event.target) || event.altKey || event.ctrlKey || event.metaKey || across.includes(event.key) || !(event.target instanceof HTMLElement)) {
      return;
    }
    const controls = controlsOf(root);
    const next = toolbarIndexAfter(event.key, controls.indexOf(event.target), controls.length);
    if (next === null || !controls.includes(event.target)) {
      return;
    }
    event.preventDefault();
    controls[next].focus();
  };

  return { onFocus, onKeyDown };
};
