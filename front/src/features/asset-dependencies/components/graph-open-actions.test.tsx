import { i18n } from '@lingui/core';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { openRecordActions } from './graph-open-actions';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

describe('openRecordActions', () => {
  it('should offer to open an asset in place, then in a new tab', () => {
    const open = vi.fn();
    const openInNewTab = vi.fn();

    const actions = openRecordActions({ record: 'asset', open, openInNewTab });
    actions[0].onSelect();
    actions[1].onSelect();

    expect(actions.map((action) => action.label)).toEqual(['Open the asset', 'Open in a new tab']);
    expect(open).toHaveBeenCalledTimes(1);
    expect(openInNewTab).toHaveBeenCalledTimes(1);
  });

  it('should name a requirement in the first entry and grey both entries with the reason', () => {
    const actions = openRecordActions({ record: 'requirement', open: () => undefined, openInNewTab: () => undefined, disabledReason: 'Here already' });

    expect(actions.map((action) => action.label)).toEqual(['Open the requirement', 'Open in a new tab']);
    expect(actions.map((action) => action.disabledReason)).toEqual(['Here already', 'Here already']);
  });
});
