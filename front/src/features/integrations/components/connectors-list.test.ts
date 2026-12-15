import { i18n } from '@lingui/core';
import { beforeAll, describe, expect, it } from 'vitest';
import { getConnectorIconBySource } from './connectors-list';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

describe('getConnectorIconBySource', () => {
  it('gives Drata its own mark', () => {
    expect(getConnectorIconBySource('drata')).toBe('/img/icon-drata.svg');
  });

  it('knows no icon for an unknown source', () => {
    expect(getConnectorIconBySource('unknown')).toBeNull();
  });
});
