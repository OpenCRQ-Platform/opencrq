import { describe, expect, it } from 'vitest';
import { buildOpenCtiObjectLink, canResyncWithConnectors, hasLiveConnectorSource, ownSourceNames } from './connectors-utils';

describe('hasLiveConnectorSource', () => {
  it('is false with no sources at all', () => {
    expect(hasLiveConnectorSource([])).toBe(false);
  });

  it('is false when every source survived its connector\'s deletion', () => {
    expect(hasLiveConnectorSource([{ connectorId: null }, { connectorId: null }])).toBe(false);
  });

  it('is true as soon as one source still has a live connector', () => {
    expect(hasLiveConnectorSource([{ connectorId: null }, { connectorId: 'conn-1' }])).toBe(true);
  });
});

describe('canResyncWithConnectors', () => {
  it('is false on an asset nothing was set on by hand', () => {
    expect(canResyncWithConnectors(0, [{ connectorId: 'conn-1' }])).toBe(false);
  });

  it('is false on a hand-created asset, whose only source is its own manual one', () => {
    expect(canResyncWithConnectors(2, [{ connectorId: null }])).toBe(false);
  });

  it('is false once the connector that observed the asset was deleted', () => {
    expect(canResyncWithConnectors(2, [{ connectorId: null }, { connectorId: null }])).toBe(false);
  });

  it('is true with a hand-set field and a live connector observing the asset', () => {
    expect(canResyncWithConnectors(1, [{ connectorId: null }, { connectorId: 'conn-1' }])).toBe(true);
  });
});

const VULNERABILITY_STIX_ID = 'vulnerability--0f2b1e3c-4a5d-4e6f-8a9b-0c1d2e3f4a5b';
const THREAT_STIX_ID = 'intrusion-set--9f8e7d6c-5b4a-4392-8271-6a5b4c3d2e1f';

describe('buildOpenCtiObjectLink', () => {
  it('resolves a STIX id through the universal id route', () => {
    expect(buildOpenCtiObjectLink('https://opencti.example.com', VULNERABILITY_STIX_ID))
      .toBe(`https://opencti.example.com/dashboard/id/${VULNERABILITY_STIX_ID}`);
  });

  it('keeps a base URL served under a path prefix', () => {
    expect(buildOpenCtiObjectLink('https://example.com/opencti/', THREAT_STIX_ID))
      .toBe(`https://example.com/opencti/dashboard/id/${THREAT_STIX_ID}`);
  });

  it('keeps a path prefix written without its trailing slash', () => {
    expect(buildOpenCtiObjectLink('https://example.com/opencti', THREAT_STIX_ID))
      .toBe(`https://example.com/opencti/dashboard/id/${THREAT_STIX_ID}`);
  });

  it('builds no link when the platform is not configured', () => {
    expect(buildOpenCtiObjectLink(null, VULNERABILITY_STIX_ID)).toBeNull();
    expect(buildOpenCtiObjectLink('   ', VULNERABILITY_STIX_ID)).toBeNull();
  });

  it('builds no link when the object carries no STIX id', () => {
    expect(buildOpenCtiObjectLink('https://opencti.example.com', null)).toBeNull();
  });

  it('builds no link from an id OpenCTI could not have generated', () => {
    expect(buildOpenCtiObjectLink('https://opencti.example.com', 'intrusion-set--seed-salt-typhoon')).toBeNull();
    expect(buildOpenCtiObjectLink('https://opencti.example.com', 'intrusion-set--42')).toBeNull();
    expect(buildOpenCtiObjectLink('https://opencti.example.com', '9f8e7d6c-5b4a-4392-8271-6a5b4c3d2e1f')).toBeNull();
  });

  it('builds no link from an unusable base URL', () => {
    expect(buildOpenCtiObjectLink('::not-a-url::', VULNERABILITY_STIX_ID)).toBeNull();
  });
});

describe('ownSourceNames', () => {
  it('keeps the order, drops a hand-made row and a repeated name', () => {
    expect(ownSourceNames([{ source: 'microsoft_graph' }, { source: null }, { source: 'xtm_one' }, { source: 'microsoft_graph' }])).toEqual(['microsoft_graph', 'xtm_one']);
  });

  it('is empty for an asset with no named source', () => {
    expect(ownSourceNames([{ source: null }])).toEqual([]);
  });
});
