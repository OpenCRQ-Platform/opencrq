import { describe, expect, it } from 'vitest';
import type { ObservationMessage } from './observation-message';
import { fitDefenceFamily, fitObservationMessage } from './message-bounds';
import { parseObservationMessage } from './observation-message';

const ASSET_ID = '0193f2a0-0000-7000-8000-000000000001';
const long = (length: number) => 'x'.repeat(length);

const technique: ObservationMessage = {
  version: '1.0',
  id: 'oaev-asset-7:T1059.001:prevention:EDR:scenario-1',
  observedAt: new Date('2026-12-01T10:00:00Z'),
  asset: { assetId: ASSET_ID },
  kind: 'attack_simulation',
  subject: { code: 'T1059.001:prevention:EDR', name: 'PowerShell' },
  tests: { techniques: ['T1059.001'], function: 'prevent', defenceFamily: 'EDR' },
  result: 'fail',
  status: 'open',
  scope: 'scenario-1',
};

describe('fitObservationMessage', () => {
  it('leaves a message within the bounds as it is', () => {
    expect(fitObservationMessage(technique)).toEqual(technique);
  });

  it('removes U+0000, which Postgres refuses in text, from what a source read, so its message is still taken', () => {
    const message = fitObservationMessage({
      ...technique,
      scope: 'scenario\u0000-1',
      provenance: { campaign: { id: 'c-1', name: 'Cred\u0000 theft' } },
      software: [{ vendor: 'ac\u0000me', name: 'httpd\u0000', version: '2.4\u0000' }],
      remediation: 'a\u0000b',
      tags: ['\u0000', 'p\u0000ci'],
    });

    expect(message).toMatchObject({
      scope: 'scenario-1',
      provenance: { campaign: { id: 'c-1', name: 'Cred theft' } },
      software: [{ vendor: 'acme', name: 'httpd', version: '2.4' }],
      remediation: 'ab',
      tags: ['pci'],
    });
    expect(parseObservationMessage(message)).toHaveProperty('message');
  });

  it('cuts what a source read past the bounds, so its message is never refused for its lengths', () => {
    const message = fitObservationMessage({
      ...technique,
      subject: { code: long(600), name: long(600), description: long(5000), cwe: ['CWE-79', 'not a CWE', 'CWE-1234567890123456'] },
      tests: { techniques: ['T1059.001', 'TA0001'], function: 'prevent', defenceFamily: long(100) },
      scope: long(3000),
      provenance: { campaign: { id: 'c-12', name: long(3000) }, link: long(3000) },
      severity: { reported: long(100) },
      software: Array.from({ length: 300 }, () => ({ vendor: long(600), name: long(600), version: long(600) })),
      versions: { installed: long(300), fixed: long(300), fixAvailable: true },
      evidence: long(3000),
      remediation: long(3000),
    });

    expect(parseObservationMessage(message)).toHaveProperty('message');
    expect(message).toMatchObject({ subject: { cwe: ['CWE-79'] }, tests: { techniques: ['T1059.001'] }, provenance: { campaign: { id: 'c-12' } } });
  });

  it('cuts two long defence families that share their start into two families, never one', () => {
    const edr = fitDefenceFamily(`${long(300)}-edr`);
    const ndr = fitDefenceFamily(`${long(300)}-ndr`);

    expect(edr).toHaveLength(256);
    expect(edr).not.toBe(ndr);
    expect(fitDefenceFamily(edr)).toBe(edr);
    expect(fitObservationMessage({ ...technique, tests: { ...technique.tests, defenceFamily: `${long(300)}-edr` } }).tests?.defenceFamily).toBe(edr);
  });

  it('cuts a defence family between two characters, never inside one', () => {
    expect(fitDefenceFamily(`${'y'.repeat(246)}🛡🛡${long(20)}`).startsWith(`${'y'.repeat(246)}~`)).toBe(true);
  });

  it('reads a technique id in lower case or padded as the id it spells', () => {
    expect(fitObservationMessage({ ...technique, tests: { ...technique.tests, techniques: [' t1059.001 '] } }).tests?.techniques).toEqual(['T1059.001']);
  });

  it('keeps the id, which says which observation it is', () => {
    expect(fitObservationMessage({ ...technique, id: long(10) }).id).toBe(long(10));
  });

  it('cuts a metadata text to its bound and leaves a number as sent', () => {
    const message = fitObservationMessage({ ...technique, metadata: [{ label: 'Banner', value: long(300), type: 'text' }, { label: 'Port', value: 8443, type: 'number' }] });

    expect(message.metadata).toEqual([{ label: 'Banner', value: long(300).slice(0, 2048), type: 'text' }, { label: 'Port', value: 8443, type: 'number' }]);
  });
});
