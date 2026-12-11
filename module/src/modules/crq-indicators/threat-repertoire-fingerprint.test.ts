import { describe, expect, it } from 'vitest';
import { threatRepertoireFingerprintOf } from './threat-repertoire-fingerprint';

const actor = (groupKey: string, techniqueExternalIds: Array<string>, share = 0.5, cveExternalIds: Array<string> = []) => ({
  groupKey,
  name: groupKey,
  share,
  techniqueExternalIds,
  actorClass: 'ransomware_operator' as const,
  cveExternalIds: new Set(cveExternalIds),
});

describe('threatRepertoireFingerprintOf', () => {
  it('should digest the same threat alike whatever the order its rows came in', () => {
    expect(threatRepertoireFingerprintOf([actor('a', ['T1190', 'T1486']), actor('b', ['T1566'])]))
      .toBe(threatRepertoireFingerprintOf([actor('b', ['T1566']), actor('a', ['T1486', 'T1190'])]));
  });

  it('should tell apart an actor that gained a technique or a CVE', () => {
    const base = threatRepertoireFingerprintOf([actor('a', ['T1190'])]);
    expect(threatRepertoireFingerprintOf([actor('a', ['T1190', 'T1486'])])).not.toBe(base);
    expect(threatRepertoireFingerprintOf([actor('a', ['T1190'], 0.5, ['CVE-2021-44228'])])).not.toBe(base);
  });

  it('should tell apart a weight moved between two actors and ignore a move below its rounding', () => {
    const base = threatRepertoireFingerprintOf([actor('a', ['T1190'], 0.5), actor('b', ['T1566'], 0.5)]);
    expect(threatRepertoireFingerprintOf([actor('a', ['T1190'], 0.6), actor('b', ['T1566'], 0.4)])).not.toBe(base);
    expect(threatRepertoireFingerprintOf([actor('a', ['T1190'], 0.500_001), actor('b', ['T1566'], 0.499_999)])).toBe(base);
  });
});
