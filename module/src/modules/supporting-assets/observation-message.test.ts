import { describe, expect, it } from 'vitest';
import type { ObservationMessage } from './observation-message';
import { isClosingStatus, messageNamespace, tallyUnapplied, validateObservationMessage } from './observation-message';
import { MANUAL_NAMESPACES, pushedWeaknessNamespace, XTM_ONE_REGISTRATION } from './finding-source-registration';

const allowed = { namespaces: ['cve', 'openaev', 'tls-pqc'], defaultNamespace: 'cve' };

const vulnerability: ObservationMessage = {
  version: '1.0',
  id: 'device-1:CVE-2024-38063',
  observedAt: new Date('2026-12-01T00:00:00Z'),
  asset: { sourceAssetId: 'device-1' },
  kind: 'vulnerability',
  subject: { code: 'CVE-2024-38063' },
  status: 'open',
};

const expectation: ObservationMessage = {
  ...vulnerability,
  id: 'asset-1:T1059.001:prevention',
  kind: 'expectation',
  subject: { namespace: 'openaev', code: 'T1059.001:prevention:EDR', name: 'PowerShell' },
  result: 'fail',
};

describe('validateObservationMessage', () => {
  it('accepts a vulnerability, a misconfiguration and an expectation that follow the rules', () => {
    expect(validateObservationMessage(vulnerability, allowed)).toBeNull();
    expect(validateObservationMessage({ ...vulnerability, kind: 'misconfiguration', subject: { namespace: 'openaev', name: 'SMB signing not required' } }, allowed)).toBeNull();
    expect(validateObservationMessage(expectation, allowed)).toBeNull();
  });

  it('refuses a version it does not know', () => {
    expect(validateObservationMessage({ ...vulnerability, version: '2.0' }, allowed)).toBe('unknown_version');
  });

  it('refuses a result on a defect and an expectation without one', () => {
    expect(validateObservationMessage({ ...vulnerability, result: 'fail' }, allowed)).toBe('result_not_allowed');
    expect(validateObservationMessage({ ...expectation, result: null }, allowed)).toBe('result_missing');
  });

  it('refuses a status its kind does not allow', () => {
    for (const status of ['fixed', 'withdrawn', 'not_reported'] as const) {
      expect(validateObservationMessage({ ...expectation, status }, allowed)).toBe('status_not_allowed');
    }
    expect(validateObservationMessage({ ...vulnerability, status: 'retired' }, allowed)).toBe('status_not_allowed');
  });

  it('refuses a subject with neither a code nor a name, and a vulnerability that names no CVE', () => {
    expect(validateObservationMessage({ ...vulnerability, kind: 'misconfiguration', subject: { code: ' ', name: null } }, allowed)).toBe('subject_missing');
    expect(validateObservationMessage({ ...vulnerability, subject: { code: 'GHSA-jfh8-c2jp-5v3q' } }, allowed)).toBe('subject_not_cve');
  });

  it('refuses a namespace the registration does not allow, the default standing for an absent one', () => {
    expect(validateObservationMessage({ ...vulnerability, subject: { namespace: 'github', code: 'CVE-2024-38063' } }, allowed)).toBe('namespace_not_allowed');
    expect(messageNamespace(vulnerability, allowed)).toBe('cve');
  });

  it('refuses a port out of range and a path or url beyond its length', () => {
    expect(validateObservationMessage({ ...vulnerability, location: { port: 0 } }, allowed)).toBe('location_invalid');
    expect(validateObservationMessage({ ...vulnerability, location: { port: 65_536 } }, allowed)).toBe('location_invalid');
    expect(validateObservationMessage({ ...vulnerability, location: { url: 'x'.repeat(2049) } }, allowed)).toBe('location_invalid');
    expect(validateObservationMessage({ ...vulnerability, location: { port: 443, protocol: 'tcp', path: '/', url: 'https://a' } }, allowed)).toBeNull();
  });
});

describe('isClosingStatus', () => {
  it('reads every status but open as a closing', () => {
    expect(isClosingStatus('open')).toBe(false);
    expect((['fixed', 'withdrawn', 'not_reported', 'retired'] as const).every((status) => isClosingStatus(status))).toBe(true);
  });
});

describe('pushedWeaknessNamespace', () => {
  it('files a weakness under the provider XTM One declares', () => {
    expect(pushedWeaknessNamespace('github', XTM_ONE_REGISTRATION)).toBe('github');
    expect(pushedWeaknessNamespace(' GitHub ', XTM_ONE_REGISTRATION)).toBe('github');
  });

  it('files an undeclared or reserved provider under the default namespace', () => {
    expect(pushedWeaknessNamespace('codeql', XTM_ONE_REGISTRATION)).toBe('xtm-one');
    expect(pushedWeaknessNamespace('openaev', { ...XTM_ONE_REGISTRATION, namespaces: [...XTM_ONE_REGISTRATION.namespaces, 'openaev'] })).toBe('xtm-one');
  });

  it('lets a person add a CVE without registering', () => {
    expect(validateObservationMessage({ ...vulnerability, asset: { assetId: 'a' } }, MANUAL_NAMESPACES)).toBeNull();
  });
});

describe('tallyUnapplied', () => {
  it('counts what was not accepted by outcome and reason, across calls', () => {
    const tally = tallyUnapplied(new Map(), [
      { answer: { outcome: 'accepted' } },
      { answer: { outcome: 'refused', reason: 'subject_missing' } },
      { answer: { outcome: 'refused', reason: 'subject_missing' } },
    ]);
    tallyUnapplied(tally, [{ answer: { outcome: 'asset_unknown' } }, { answer: { outcome: 'ignored', reason: 'older' } }]);

    expect(Object.fromEntries(tally)).toEqual({ 'refused:subject_missing': 2, 'asset_unknown': 1, 'ignored:older': 1 });
  });
});
