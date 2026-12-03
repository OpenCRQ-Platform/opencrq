import { describe, expect, it } from 'vitest';
import { hiddenExcept, resolveHidden, shownChoice, toggleHidden } from './hidden-options-utils';

const OPTIONS: ReadonlyArray<string> = ['low', 'medium', 'high'];

describe('resolveHidden', () => {
  it('should let the ids pass while the options load', () => {
    expect(resolveHidden(['low', 'gone'], undefined, undefined)).toEqual(['low', 'gone']);
  });

  it('should drop an id no option has any more', () => {
    expect(resolveHidden(['low', 'gone'], undefined, OPTIONS)).toEqual(['low']);
  });

  it('should hide every option but the legacy choice while nothing is hidden', () => {
    expect(resolveHidden([], 'medium', OPTIONS)).toEqual(['low', 'high']);
  });

  it('should ignore a legacy choice no option has, and one an explicit hidden id outranks', () => {
    expect(resolveHidden([], 'gone', OPTIONS)).toEqual([]);
    expect(resolveHidden(['high'], 'medium', OPTIONS)).toEqual(['high']);
  });

  it('should map an id onto the spelling the options hold when compared by key', () => {
    expect(resolveHidden(['finance'], undefined, ['Finance', 'Legal'], (id) => id.toLowerCase())).toEqual(['Finance']);
    expect(resolveHidden([], 'LEGAL', ['Finance', 'Legal'], (id) => id.toLowerCase())).toEqual(['Finance']);
  });
});

describe('toggleHidden', () => {
  it('should hide a shown option and show a hidden one, in the order of the options', () => {
    expect(toggleHidden(['high'], OPTIONS, 'low')).toEqual(['low', 'high']);
    expect(toggleHidden(['low', 'high'], OPTIONS, 'high')).toEqual(['low']);
  });
});

describe('hiddenExcept', () => {
  it('should hide everything but the chosen option', () => {
    expect(hiddenExcept(OPTIONS, 'medium')).toEqual(['low', 'high']);
  });
});

describe('shownChoice', () => {
  it('should read nothing hidden as all', () => {
    expect(shownChoice(OPTIONS, [])).toEqual({ kind: 'all' });
  });

  it('should read exactly one shown option as that option', () => {
    expect(shownChoice(OPTIONS, ['low', 'high'])).toEqual({ kind: 'one', id: 'medium' });
  });

  it('should read any other set as several', () => {
    expect(shownChoice(OPTIONS, ['low'])).toEqual({ kind: 'several' });
    expect(shownChoice(OPTIONS, [...OPTIONS])).toEqual({ kind: 'several' });
  });
});
