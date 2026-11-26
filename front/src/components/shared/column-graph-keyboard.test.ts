import { i18n } from '@lingui/core';
import { beforeAll, describe, expect, it } from 'vitest';
import { listIndexAfter, shortcutAria, shortcutKeys, shortcutOf, toolbarIndexAfter, toolbarTabStop, wheelZoomKeys } from './column-graph-keyboard';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

const press = (key: string, modifiers: Partial<{ shiftKey: boolean, ctrlKey: boolean, metaKey: boolean, altKey: boolean }> = {}) => ({
  key,
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...modifiers,
});

describe('shortcutOf', () => {
  it.each([
    [press('f'), 'fit'],
    [press('F', { shiftKey: true }), 'fitSelection'],
    [press('+'), 'zoomIn'],
    [press('='), 'zoomIn'],
    [press('-'), 'zoomOut'],
    [press('l'), 'locate'],
    [press('c'), 'focus'],
    [press('r'), 'relayout'],
    [press('/'), 'search'],
    [press('n'), 'selectNeighbours'],
    [press('h'), 'hide'],
    [press('H', { shiftKey: true }), 'showHidden'],
    [press('a', { ctrlKey: true }), 'selectAll'],
    [press('a', { metaKey: true }), 'selectAll'],
    [press('z', { ctrlKey: true }), 'undo'],
    [press('Z', { ctrlKey: true, shiftKey: true }), 'redo'],
    [press('y', { metaKey: true }), 'redo'],
    [press('M', { shiftKey: true }), 'fullScreen'],
    [press('g'), 'legend'],
    [press('Escape'), 'escape'],
    [press('ContextMenu'), 'menu'],
    [press('F10', { shiftKey: true }), 'menu'],
    [press('?', { shiftKey: true }), 'help'],
  ])('reads %o as %s', (event, shortcut) => {
    expect(shortcutOf(event)).toBe(shortcut);
  });

  it('leaves the browser its own combinations and the keys it does not know', () => {
    expect(shortcutOf(press('f', { ctrlKey: true }))).toBeNull();
    expect(shortcutOf(press('h', { altKey: true }))).toBeNull();
    expect(shortcutOf(press('m'))).toBeNull();
    expect(shortcutOf(press('G', { shiftKey: true }))).toBeNull();
    expect(shortcutOf(press('R', { shiftKey: true }))).toBeNull();
    expect(shortcutOf(press('F10'))).toBeNull();
    expect(shortcutOf(press('x'))).toBeNull();
  });
});

describe('shortcutAria', () => {
  it('writes the modifiers and the keys as aria-keyshortcuts does', () => {
    expect(shortcutAria('selectAll', false)).toBe('Control+A');
    expect(shortcutAria('selectAll', true)).toBe('Meta+A');
    expect(shortcutAria('showHidden', false)).toBe('Shift+H');
    expect(shortcutAria('escape', false)).toBe('Escape');
    expect(shortcutAria('fit', false)).toBe('F');
  });
});

describe('shortcutKeys', () => {
  it('spells the command key of macOS and the Control key elsewhere', () => {
    expect(shortcutKeys('selectAll', true)).toEqual(['⌘', 'A']);
    expect(shortcutKeys('selectAll', false)).toEqual(['Ctrl', 'A']);
  });
});

describe('listIndexAfter', () => {
  it('moves by one, by ten with the page keys, and to the ends, never past them', () => {
    expect(listIndexAfter('ArrowDown', 3, 5)).toBe(4);
    expect(listIndexAfter('ArrowDown', 4, 5)).toBe(4);
    expect(listIndexAfter('ArrowUp', 0, 5)).toBe(0);
    expect(listIndexAfter('PageDown', 2, 30)).toBe(12);
    expect(listIndexAfter('PageUp', 2, 30)).toBe(0);
    expect(listIndexAfter('End', 2, 30)).toBe(29);
    expect(listIndexAfter('Home', 9, 30)).toBe(0);
    expect(listIndexAfter('Enter', 2, 30)).toBeNull();
  });
});

describe('toolbarIndexAfter', () => {
  it('goes round the ends', () => {
    expect(toolbarIndexAfter('ArrowRight', 2, 3)).toBe(0);
    expect(toolbarIndexAfter('ArrowLeft', 0, 3)).toBe(2);
    expect(toolbarIndexAfter('End', 0, 3)).toBe(2);
    expect(toolbarIndexAfter('a', 0, 3)).toBeNull();
  });
});

describe('toolbarTabStop', () => {
  it('keeps the control last used', () => {
    expect(toolbarTabStop(2, 4)).toBe(2);
  });

  it('falls back to the first when the control last used is gone or never was', () => {
    expect(toolbarTabStop(-1, 4)).toBe(0);
    expect(toolbarTabStop(4, 4)).toBe(0);
  });

  it('leaves the stops alone when no control is reachable', () => {
    expect(toolbarTabStop(0, 0)).toBeNull();
    expect(toolbarTabStop(-1, 0)).toBeNull();
  });
});

describe('wheelZoomKeys', () => {
  it('is the wheel alone in full screen', () => {
    expect(wheelZoomKeys(true, false)).toEqual(['Wheel']);
  });

  it('asks for the modifier of the keyboard out of full screen', () => {
    expect(wheelZoomKeys(false, true)).toEqual(['⌘', 'Wheel']);
    expect(wheelZoomKeys(false, false)).toEqual(['Ctrl', 'Wheel']);
  });
});
