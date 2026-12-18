import { describe, expect, it } from 'vitest';
import type { PushedEvidenceInput } from './types';
import { parseObservationMessage } from './observation-message';
import { xtmOneFindingId, xtmOnePushAnswers, xtmOnePushMessages, xtmOneReason, xtmOneWithdrawalAnswers, xtmOneWithdrawalMessages } from './xtm-one-adapter';

const ASSET_ID = '0193f2a0-0000-7000-8000-000000000001';
const observedAt = new Date('2026-12-01T10:00:00Z');

const cve: PushedEvidenceInput = {
  source: 'tenable',
  externalId: 'f-1',
  asset: { sourceAssetId: 'xtm-asset-1' },
  cveId: 'cve-2024-38063 ',
  status: 'open',
  observedAt,
  severity: 'High',
  readsVersion: true,
  externalReference: 'https://tenable.example/f-1',
  cwes: ['CWE-787', 'CWE-787'],
  installedVersion: '1.0',
  fixedVersion: '1.1',
  fixAvailable: true,
};

const weakness: PushedEvidenceInput = {
  source: 'github',
  externalId: 'w-1',
  asset: { supportingAssetId: ASSET_ID },
  weakness: ' codeql: js/sql-injection ',
  status: 'fixed',
  observedAt,
};

describe('xtmOnePushMessages', () => {
  it('turns a pushed CVE into a vulnerability message carrying its one-source values in their blocks', () => {
    const [message] = xtmOnePushMessages([cve]);

    expect(message).toEqual({
      version: '1.0',
      id: 'xtm_one:tenable:f-1',
      observedAt,
      status: 'open',
      asset: { sourceAssetId: 'xtm-asset-1' },
      kind: 'vulnerability',
      subject: { code: 'CVE-2024-38063', description: null, cwe: ['CWE-787'] },
      subSource: 'tenable',
      scope: 'tenable',
      provenance: { link: 'https://tenable.example/f-1' },
      severity: { reported: 'High' },
      versions: { installed: '1.0', fixed: '1.1', fixAvailable: true, read: true },
    });
    expect(parseObservationMessage(message)).toHaveProperty('message');
  });

  it('turns a pushed weakness into a misconfiguration named by its text, provider prefix kept, on the OpenCRQ asset it names', () => {
    const [message] = xtmOnePushMessages([weakness]);

    expect(message).toMatchObject({
      id: 'xtm_one:github:w-1',
      status: 'fixed',
      asset: { assetId: ASSET_ID },
      kind: 'misconfiguration',
      subject: { name: 'codeql: js/sql-injection', description: null, cwe: null },
      subSource: 'github',
      versions: { installed: null, fixed: null, fixAvailable: null, read: false },
    });
    expect(parseObservationMessage(message)).toHaveProperty('message');
  });
});

describe('xtmOnePushMessages, name and description', () => {
  it('names a weakness by its name when it has one, and by its own text when the name is blank or null', () => {
    const named = (name: string | null | undefined) => xtmOnePushMessages([{ ...weakness, weakness: 'rule-1f0c', name }])[0].subject;

    expect(named(' Storage account allows public access ')).toMatchObject({ name: 'Storage account allows public access' });
    expect(named('   ')).toMatchObject({ name: 'rule-1f0c' });
    expect(named(null)).toMatchObject({ name: 'rule-1f0c' });
    expect(named(undefined)).toMatchObject({ name: 'rule-1f0c' });
  });

  it('carries the description of a CVE and of a weakness trimmed, null when it is blank or absent', () => {
    const subjects = xtmOnePushMessages([
      { ...cve, description: '  Remote code execution.  ' },
      { ...weakness, description: 'Public bucket.' },
      { ...weakness, description: '  ' },
      { ...weakness, description: null },
      weakness,
    ]).map((message) => message.subject?.description);

    expect(subjects).toEqual(['Remote code execution.', 'Public bucket.', null, null, null]);
  });

  it('never names a CVE by a name', () => {
    expect(xtmOnePushMessages([{ ...cve, name: 'Windows RCE' }])[0].subject).toMatchObject({ code: 'CVE-2024-38063' });
    expect(xtmOnePushMessages([{ ...cve, name: 'Windows RCE' }])[0].subject).not.toHaveProperty('name');
  });
});

describe('xtmOneWithdrawalMessages', () => {
  it('withdraws, undated, only what was pushed, on the asset and the subject its observation is bound to', () => {
    const held = new Map([
      [xtmOneFindingId(cve), { supportingAssetId: ASSET_ID, cveCode: 'CVE-2024-38063', misconfigurationDetail: null }],
      [xtmOneFindingId(weakness), { supportingAssetId: ASSET_ID, cveCode: null, misconfigurationDetail: 'codeql: js/sql-injection' }],
    ]);

    const messages = xtmOneWithdrawalMessages({ findings: [cve, weakness, { source: 'snyk', externalId: 'never' }], heldById: held });

    expect(messages).toEqual([
      { version: '1.0', id: 'xtm_one:tenable:f-1', status: 'withdrawn', asset: { assetId: ASSET_ID }, kind: 'vulnerability', subject: { code: 'CVE-2024-38063' }, subSource: 'tenable' },
      { version: '1.0', id: 'xtm_one:github:w-1', status: 'withdrawn', asset: { assetId: ASSET_ID }, kind: 'misconfiguration', subject: { name: 'codeql: js/sql-injection' }, subSource: 'github' },
    ]);
    expect(messages.every((message) => 'message' in parseObservationMessage(message))).toBe(true);
  });
});

describe('xtmOneReason', () => {
  it('words why XTM One sent each message', () => {
    expect(xtmOneReason({ status: 'open', subSource: 'tenable' })).toBe('Reported by tenable through XTM One');
    expect(xtmOneReason({ status: 'fixed', subSource: 'tenable' })).toBe('Reported fixed by tenable through XTM One');
    expect(xtmOneReason({ status: 'withdrawn', subSource: 'tenable' })).toBe('Withdrawn by XTM One');
  });
});

describe('xtmOnePushAnswers', () => {
  it('answers each pushed finding in its order, an accepted one by what it did', () => {
    const answers = xtmOnePushAnswers([cve, weakness, cve], [
      { id: 'xtm_one:tenable:f-1', supportingAssetId: ASSET_ID, answer: { outcome: 'accepted' } },
      { id: 'xtm_one:github:w-1', supportingAssetId: null, answer: { outcome: 'asset_unknown' } },
      { id: 'xtm_one:tenable:f-1', supportingAssetId: null, answer: { outcome: 'refused', reason: 'invalid_message' } },
    ], () => 'matched');

    expect(answers).toEqual([
      { source: 'tenable', externalId: 'f-1', supportingAssetId: ASSET_ID, outcome: 'matched' },
      { source: 'github', externalId: 'w-1', supportingAssetId: null, outcome: 'asset_unknown' },
      { source: 'tenable', externalId: 'f-1', supportingAssetId: null, outcome: 'refused', reason: 'invalid_message' },
    ]);
  });
});

describe('xtmOneWithdrawalAnswers', () => {
  it('answers a finding never pushed as ignored, never opened', () => {
    const answers = xtmOneWithdrawalAnswers([cve, { source: 'snyk', externalId: 'never' }], new Map([['xtm_one:tenable:f-1', { outcome: 'accepted' as const }]]));

    expect(answers).toEqual([
      { source: 'tenable', externalId: 'f-1', outcome: 'accepted' },
      { source: 'snyk', externalId: 'never', outcome: 'ignored', reason: 'never_opened' },
    ]);
  });
});
