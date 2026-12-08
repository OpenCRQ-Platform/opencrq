import { describe, expect, it } from 'vitest';
import { buildHndlMirrorObjects, LEDGERLINE_ORGANIZATION_STIX_ID } from './hndl-demo';

const STIX_UUID = /^relationship--[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

describe('buildHndlMirrorObjects', () => {
  const relationships = buildHndlMirrorObjects(new Date('2026-12-05T00:00:00Z')).filter((object) => object.type === 'relationship');

  it('should give every relationship a distinct STIX id OpenCTI could resolve, so the screens can link it', () => {
    expect(relationships.length).toBeGreaterThan(0);
    expect(relationships.filter((object) => !STIX_UUID.test(object.id))).toEqual([]);
    expect(new Set(relationships.map((object) => object.id)).size).toBe(relationships.length);
  });

  it('should keep the same ids from one seed to the next', () => {
    const victims = (now: Date) => buildHndlMirrorObjects(now)
      .filter((object) => object.type === 'relationship' && object['target_ref'] === LEDGERLINE_ORGANIZATION_STIX_ID)
      .map((object) => object.id);

    expect(victims(new Date('2027-01-01T00:00:00Z'))).toEqual(victims(new Date('2026-12-05T00:00:00Z')));
    expect(victims(new Date('2026-12-05T00:00:00Z'))).toHaveLength(2);
  });
});
