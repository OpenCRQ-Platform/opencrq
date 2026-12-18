import { describe, expect, it, vi } from 'vitest';
import type { ObservationMessage } from '@app/module';
import { parseObservationMessage } from '@app/module';
import type { InjectExpectationOutput, InjectExpectationResult, OpenaevCveRawRow, RelatedFindingOutput } from './openaev-legacy-types';
import { openaevLinker } from '../openaev-mapping-utils';
import {
  aggregateByPlatformType,
  buildCveMessages,
  buildExpectationMessages,
  chunkCveRowsByAsset,
  collectCveRawRows,
  cveIdentifierOf,
} from './openaev-legacy-mapping';

const linkTo = openaevLinker('https://openaev.example.com', 'tenant-1');

// The fixtures name assets by short labels, where a message names an OpenCRQ asset by its UUID.
const parsed = (message: ObservationMessage) => parseObservationMessage({ ...message, asset: { assetId: '0193f2a0-0000-7000-8000-000000000001' } });

const r = (sourcePlatform: string | null, score: number | null): InjectExpectationResult =>
  ({ sourceId: 'x', sourcePlatform, score });

describe('aggregateByPlatformType', () => {
  const expectedScore = 100;

  it('returns empty map for empty results', () => {
    expect(aggregateByPlatformType([], expectedScore).size).toBe(0);
  });

  it('skips results with no sourcePlatform', () => {
    const results = [r(null, 100)];
    expect(aggregateByPlatformType(results, expectedScore).size).toBe(0);
  });

  it('isExposed=false when score >= expectedScore (detected/prevented)', () => {
    const results = [r('SIEM', 100)];
    const map = aggregateByPlatformType(results, expectedScore);
    expect(map.get('SIEM')).toEqual({ isExposed: false });
  });

  it('isExposed=true when score < expectedScore (missed)', () => {
    const results = [r('SIEM', 0)];
    const map = aggregateByPlatformType(results, expectedScore);
    expect(map.get('SIEM')).toEqual({ isExposed: true });
  });

  it('takes max score when multiple results for same platform type (max wins)', () => {
    const results = [r('SIEM', 0), r('SIEM', 100)];
    const map = aggregateByPlatformType(results, expectedScore);
    expect(map.get('SIEM')).toEqual({ isExposed: false });
  });

  it('preserves per-platform-type granularity', () => {
    const results = [r('SIEM', 0), r('EDR', 100)];
    const map = aggregateByPlatformType(results, expectedScore);
    expect(map.get('SIEM')).toEqual({ isExposed: true });
    expect(map.get('EDR')).toEqual({ isExposed: false });
  });

  it('handles partial score (non-zero but below expectedScore)', () => {
    const results = [r('NDR', 50)];
    const map = aggregateByPlatformType(results, expectedScore);
    expect(map.get('NDR')).toEqual({ isExposed: true });
  });

  it('handles missing score as 0', () => {
    const results = [r('SIEM', null)];
    const map = aggregateByPlatformType(results, expectedScore);
    expect(map.get('SIEM')).toEqual({ isExposed: true });
  });

  it('trims platform keys so padded values aggregate under their family', () => {
    const map = aggregateByPlatformType([r(' SIEM ', 100)], expectedScore);
    expect(map.get('SIEM')).toEqual({ isExposed: false });
  });

  it('skips whitespace-only platforms', () => {
    expect(aggregateByPlatformType([r('   ', 100)], expectedScore).size).toBe(0);
  });
});

describe('cveIdentifierOf', () => {
  const finding = (overrides: Partial<RelatedFindingOutput> = {}): RelatedFindingOutput => ({
    finding_id: 'finding-1',
    finding_type: 'cve',
    finding_value: 'CVE-2024-1234',
    finding_assets: [{ asset_id: 'asset-1' }],
    ...overrides,
  });

  it('extracts a normal cve identifier', () => {
    expect(cveIdentifierOf(finding({ finding_value: 'CVE-2024-1234' }))).toBe('CVE-2024-1234');
  });

  it('normalises a lowercase cve identifier to uppercase', () => {
    expect(cveIdentifierOf(finding({ finding_value: 'cve-2024-1234' }))).toBe('CVE-2024-1234');
  });

  it('trims surrounding whitespace on a cve identifier', () => {
    expect(cveIdentifierOf(finding({ finding_value: '  CVE-2024-1234  ' }))).toBe('CVE-2024-1234');
  });

  it('rejects a cve value that is not an identifier', () => {
    expect(cveIdentifierOf(finding({ finding_value: 'not-a-cve' }))).toBeNull();
  });

  it('extracts a cve named in a vulnerability name', () => {
    expect(cveIdentifierOf(finding({ finding_type: 'vulnerability', finding_value: 'EternalBlue CVE-2017-0144 [vulnerable]' }))).toBe('CVE-2017-0144');
  });

  it('returns null for a vulnerability whose name carries no cve', () => {
    expect(cveIdentifierOf(finding({ finding_type: 'vulnerability', finding_value: 'EternalBlue [vulnerable]' }))).toBeNull();
  });

  it('takes the first of two cve identifiers named in a vulnerability name', () => {
    expect(cveIdentifierOf(finding({ finding_type: 'vulnerability', finding_value: 'CVE-2017-0144 and CVE-2021-1234 [vulnerable]' }))).toBe('CVE-2017-0144');
  });

  it('skips a vulnerability whose status says not vulnerable', () => {
    expect(cveIdentifierOf(finding({ finding_type: 'vulnerability', finding_value: 'Log4Shell CVE-2021-45046 [not vulnerable]' }))).toBeNull();
    expect(cveIdentifierOf(finding({ finding_type: 'vulnerability', finding_value: 'Log4Shell CVE-2021-45046 [NOT_VULNERABLE]' }))).toBeNull();
    expect(cveIdentifierOf(finding({ finding_type: 'vulnerability', finding_value: 'Log4Shell CVE-2021-45046 [not-vulnerable]' }))).toBeNull();
  });

  it('keeps a vulnerability whose status is partially vulnerable or unknown', () => {
    expect(cveIdentifierOf(finding({ finding_type: 'vulnerability', finding_value: 'Log4Shell CVE-2021-45046 [partially vulnerable]' }))).toBe('CVE-2021-45046');
    expect(cveIdentifierOf(finding({ finding_type: 'vulnerability', finding_value: 'Log4Shell CVE-2021-45046 [exploited]' }))).toBe('CVE-2021-45046');
  });

  it('ignores a cve named only in the vulnerability status', () => {
    expect(cveIdentifierOf(finding({ finding_type: 'vulnerability', finding_value: 'Missing patch [CVE-2021-1234 not detected]' }))).toBeNull();
  });

  it('ignores a cve named only in the status when the vulnerability name is empty', () => {
    expect(cveIdentifierOf(finding({ finding_type: 'vulnerability', finding_value: ' [CVE-2021-1234 not detected]' }))).toBeNull();
  });

  // The name half stops at the FIRST bracket, so a name carrying brackets of its own loses whatever
  // follows them — the price of never reading the status, which the next two cases cover.
  it('drops a bracketed segment of the vulnerability name rather than risk reading the status', () => {
    expect(cveIdentifierOf(finding({ finding_type: 'vulnerability', finding_value: 'Patch [CVE-2024-2222] [not vulnerable]' }))).toBeNull();
  });

  it('ignores a cve named in a status that carries brackets of its own', () => {
    expect(cveIdentifierOf(finding({ finding_type: 'vulnerability', finding_value: 'Missing patch [CVE-2021-1234 [not detected]]' }))).toBeNull();
  });

  it('reads no cve from a bracketed name segment that carries none', () => {
    expect(cveIdentifierOf(finding({ finding_type: 'vulnerability', finding_value: 'EternalBlue [batch 2] [vulnerable]' }))).toBeNull();
  });

  it('treats the whole value as the name when a vulnerability value carries no bracket', () => {
    expect(cveIdentifierOf(finding({ finding_type: 'vulnerability', finding_value: 'CVE-2017-0144 unbracketed' }))).toBe('CVE-2017-0144');
  });

  it('rejects an identifier glued to a longer token in a vulnerability name', () => {
    expect(cveIdentifierOf(finding({ finding_type: 'vulnerability', finding_value: 'XCVE-2024-1234 [vulnerable]' }))).toBeNull();
    expect(cveIdentifierOf(finding({ finding_type: 'vulnerability', finding_value: 'CVE-2024-1234suffix [vulnerable]' }))).toBeNull();
  });

  it('returns null for an unexpected finding type', () => {
    expect(cveIdentifierOf(finding({ finding_type: 'portscan', finding_value: 'CVE-2024-1234' }))).toBeNull();
  });

  it('returns null when the finding carries no type at all, which the schema allows', () => {
    expect(cveIdentifierOf(finding({ finding_type: undefined, finding_value: 'CVE-2024-1234' }))).toBeNull();
    expect(cveIdentifierOf(finding({ finding_type: null, finding_value: 'CVE-2024-1234' }))).toBeNull();
  });
});

describe('chunkCveRowsByAsset', () => {
  const row = (supportingAssetId: string, cveIdentifier: string): OpenaevCveRawRow => ({
    cveIdentifier,
    supportingAssetId,
    findingId: `finding-${supportingAssetId}-${cveIdentifier}`,
    injectId: null,
    simulationId: null,
    simulationName: null,
    findingUpdatedAt: null,
  });

  it('caps a chunk at the given number of assets', () => {
    const rows = ['a-1', 'a-2', 'a-3', 'a-4', 'a-5'].map((assetId) => row(assetId, 'CVE-2024-1234'));

    const chunks = chunkCveRowsByAsset(rows, 2);

    expect(chunks.map((chunk) => chunk.length)).toEqual([2, 2, 1]);
  });

  it('keeps every row of one asset in the same chunk, whatever order they arrive in', () => {
    const rows = [
      row('a-1', 'CVE-2024-1111'),
      row('a-2', 'CVE-2024-2222'),
      row('a-1', 'CVE-2024-3333'),
      row('a-3', 'CVE-2024-4444'),
    ];

    const chunks = chunkCveRowsByAsset(rows, 1);

    expect(chunks).toHaveLength(3);
    expect(chunks[0].map((cveRow) => cveRow.cveIdentifier)).toEqual(['CVE-2024-1111', 'CVE-2024-3333']);
  });

  it('returns no chunk at all for no rows', () => {
    expect(chunkCveRowsByAsset([], 10)).toEqual([]);
  });
});

describe('collectCveRawRows', () => {
  const finding = (overrides: Partial<RelatedFindingOutput> = {}): RelatedFindingOutput => ({
    finding_id: 'finding-1',
    finding_type: 'cve',
    finding_value: 'CVE-2024-1234',
    finding_assets: [{ asset_id: 'asset-1' }],
    finding_inject: { inject_id: 'inject-1' },
    ...overrides,
  });

  it('skips findings with no CVE identifier', () => {
    expect(collectCveRawRows([finding({ finding_value: undefined })])).toHaveLength(0);
  });

  it('skips a finding whose finding_type is not cve or vulnerability', () => {
    expect(collectCveRawRows([finding({ finding_type: 'portscan' })])).toHaveLength(0);
  });

  it('emits one row per (finding, asset) pair', () => {
    const rows = collectCveRawRows([finding({ finding_assets: [{ asset_id: 'asset-1' }, { asset_id: 'asset-2' }], finding_updated_at: '2026-01-15T10:00:00Z' })]);
    expect(rows).toEqual([
      { cveIdentifier: 'CVE-2024-1234', supportingAssetId: 'asset-1', findingId: 'finding-1', injectId: 'inject-1', simulationId: null, simulationName: null, findingUpdatedAt: '2026-01-15T10:00:00Z' },
      { cveIdentifier: 'CVE-2024-1234', supportingAssetId: 'asset-2', findingId: 'finding-1', injectId: 'inject-1', simulationId: null, simulationName: null, findingUpdatedAt: '2026-01-15T10:00:00Z' },
    ]);
  });

  it('defaults injectId to null when the finding has no linked inject', () => {
    const rows = collectCveRawRows([finding({ finding_inject: null })]);
    expect(rows[0].injectId).toBeNull();
  });

  it('defaults findingUpdatedAt to null when not provided', () => {
    const rows = collectCveRawRows([finding({ finding_updated_at: undefined })]);
    expect(rows[0].findingUpdatedAt).toBeNull();
  });

  it('extracts simulationId and simulationName from finding_simulation when provided', () => {
    const rows = collectCveRawRows([finding({ finding_simulation: { exercise_id: 'ex-42', exercise_name: 'Ransomware Drill' } })]);
    expect(rows[0].simulationId).toBe('ex-42');
    expect(rows[0].simulationName).toBe('Ransomware Drill');
  });

  it('defaults simulationId and simulationName to null for an atomic test finding, whose finding_simulation is absent rather than null', () => {
    const rows = collectCveRawRows([finding()]);
    expect(rows[0].simulationId).toBeNull();
    expect(rows[0].simulationName).toBeNull();
  });
});

describe('buildExpectationMessages', () => {
  const expectation = (overrides: Partial<InjectExpectationOutput> = {}): InjectExpectationOutput => ({
    inject_expectation_id: 'exp-1',
    inject_expectation_type: 'DETECTION',
    inject_expectation_status: 'FAILED',
    inject_expectation_inject: 'inject-1',
    inject_expectation_asset: 'asset-1',
    inject_expectation_expected_score: 100,
    inject_expectation_results: [{ sourceId: 'x', sourcePlatform: 'SIEM', score: 0 }],
    ...overrides,
  });

  const baseParams = {
    linkTo,
    assetIdMap: new Map([['asset-1', 'sa-1']]),
    exerciseInjectPatterns: new Map([['inject-1', ['T1110.001']]]),
    techniqueNames: new Map([['T1110.001', 'Password Guessing']]),
    scenarioId: 'scenario-1',
    scenarioName: 'Credential Harvesting',
    exerciseId: 'ex-1',
    exerciseUpdatedAt: null as string | null,
  };
  const family = (rows: ReadonlyArray<ObservationMessage>, name: string) => rows.find((row) => row.test?.control === name);

  it('words the verdict by its family alone, the scenario being the campaign and the inject its link', () => {
    const [row] = buildExpectationMessages({ ...baseParams, relevant: [expectation()] });
    expect(row).toMatchObject({
      evidence: 'Not detected by SIEM',
      provenance: { campaign: { id: 'scenario-1', name: 'Credential Harvesting' }, link: 'https://openaev.example.com/tenant-1/admin/simulations/ex-1/injects/inject-1/findings' },
    });
    expect(row).not.toHaveProperty('scope');
  });

  it('names the procedure of the inject an expectation belongs to, in its test and its id', () => {
    const procedure = { id: 'openaev:contract-1', name: 'Brute force' };
    const rows = buildExpectationMessages({
      ...baseParams,
      exerciseInjectProcedures: new Map([['inject-1', procedure]]),
      relevant: [expectation()],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].test?.procedure).toEqual(procedure);
    expect(rows[0].id.endsWith(':openaev:contract-1')).toBe(true);
  });

  it('names no procedure for an inject the procedures do not hold', () => {
    const rows = buildExpectationMessages({
      ...baseParams,
      exerciseInjectProcedures: new Map([['other-inject', { id: 'openaev:contract-1', name: 'Brute force' }]]),
      relevant: [expectation()],
    });
    expect(rows[0].test?.procedure).toBeNull();
    expect(rows[0].id).not.toContain('openaev:');
  });

  it('skips expectations whose asset has no resolved supporting asset', () => {
    const rows = buildExpectationMessages({ ...baseParams, relevant: [expectation({ inject_expectation_asset: 'unknown-asset' })] });
    expect(rows).toHaveLength(0);
  });

  it('skips expectations whose inject has no cached attack patterns', () => {
    const rows = buildExpectationMessages({ ...baseParams, exerciseInjectPatterns: new Map(), relevant: [expectation()] });
    expect(rows).toHaveLength(0);
  });

  it('skips expectations with an unrecognised expectation type', () => {
    const rows = buildExpectationMessages({ ...baseParams, relevant: [expectation({ inject_expectation_type: 'MANUAL' })] });
    expect(rows).toHaveLength(0);
  });

  it('reports and skips techniques not found locally', () => {
    const onSkippedTechnique = vi.fn();
    const rows = buildExpectationMessages({ ...baseParams, techniqueNames: new Map(), relevant: [expectation()], onSkippedTechnique });
    expect(rows).toHaveLength(0);
    expect(onSkippedTechnique).toHaveBeenCalledWith('T1110.001');
  });

  it('sends one message per (technique × security platform type)', () => {
    const rows = buildExpectationMessages({
      ...baseParams,
      exerciseInjectPatterns: new Map([['inject-1', ['T1110.001', 'T1078']]]),
      techniqueNames: new Map([['T1110.001', 'Password Guessing'], ['T1078', 'Valid Accounts']]),
      relevant: [expectation({ inject_expectation_status: 'FAILED', inject_expectation_results: [{ sourceId: 'x', sourcePlatform: 'SIEM', score: 0 }, { sourceId: 'y', sourcePlatform: 'EDR', score: 100 }] })],
    });
    expect(rows).toHaveLength(4); // 2 techniques × 2 platform types
    expect(rows.every((row) => row.kind === 'attack_simulation' && 'assetId' in row.asset && row.asset.assetId === 'sa-1')).toBe(true);
    expect(rows.find((row) => row.test?.technique === 'T1110.001' && row.test.control === 'SIEM')).toMatchObject({ result: 'fail', test: { function: 'detect' } });
    expect(rows.find((row) => row.test?.technique === 'T1110.001' && row.test.control === 'EDR')).toMatchObject({ result: 'pass' });
  });

  it('derives the result from the family score even when the global status disagrees', () => {
    const rows = buildExpectationMessages({
      ...baseParams,
      relevant: [expectation({ inject_expectation_status: 'SUCCESS', inject_expectation_results: [{ sourceId: 'x', sourcePlatform: 'SIEM', score: 0 }] })],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].result).toBe('fail');
  });

  it('gives each family its own verdict and evidence when results diverge', () => {
    const rows = buildExpectationMessages({
      ...baseParams,
      relevant: [expectation({
        inject_expectation_status: 'SUCCESS',
        inject_expectation_results: [
          { sourceId: 'x', sourcePlatform: 'EDR', score: 100 },
          { sourceId: 'y', sourcePlatform: 'SIEM', score: 0 },
        ],
      })],
    });
    expect(rows).toHaveLength(2);
    const edr = family(rows, 'EDR');
    const siem = family(rows, 'SIEM');
    expect(edr).toMatchObject({ result: 'pass' });
    expect(edr?.evidence).toMatch(/^Detected by EDR/);
    expect(siem).toMatchObject({ result: 'fail' });
    expect(siem?.evidence).toMatch(/^Not detected by SIEM/);
  });

  it.each([null, undefined])('falls back to the status verdict when the expected score is %s', (expectedScore) => {
    const rows = buildExpectationMessages({
      ...baseParams,
      relevant: [expectation({
        inject_expectation_status: 'FAILED',
        inject_expectation_expected_score: expectedScore,
        inject_expectation_results: [{ sourceId: 'x', sourcePlatform: 'SIEM', score: 100 }],
      })],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].result).toBe('fail');
  });

  it('keeps the status verdict for the unknown family (no scored results)', () => {
    const rows = buildExpectationMessages({
      ...baseParams,
      relevant: [expectation({ inject_expectation_status: 'SUCCESS', inject_expectation_results: [] })],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ test: { control: null }, result: 'pass', evidence: 'Detected by unknown' });
  });

  it('matches a padded sourcePlatform to its aggregate instead of the status fallback', () => {
    const rows = buildExpectationMessages({
      ...baseParams,
      relevant: [expectation({
        inject_expectation_status: 'FAILED',
        inject_expectation_results: [{ sourceId: 'x', sourcePlatform: ' SIEM ', score: 100 }],
      })],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ test: { control: 'SIEM' }, result: 'pass' });
  });

  it('skips pending expectations (not measured yet)', () => {
    const rows = buildExpectationMessages({
      ...baseParams,
      relevant: [expectation({ inject_expectation_status: 'PENDING' })],
    });
    expect(rows).toHaveLength(0);
  });

  it('falls back to the unknown defence family when sourcePlatform is missing', () => {
    const rows = buildExpectationMessages({
      ...baseParams,
      relevant: [expectation({ inject_expectation_status: 'FAILED', inject_expectation_results: [{ sourceId: 'x', sourcePlatform: null, score: 0 }] })],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].test?.control).toBeNull();
    expect(rows[0].evidence).toMatch(/by unknown/);
  });

  it('keys the message by the OpenAEV asset, the technique, the expectation type, the platform and the scenario, never the expectation id', () => {
    const rows = buildExpectationMessages({ ...baseParams, relevant: [expectation({ inject_expectation_id: 'exp-42' })] });
    expect(rows[0].id).toBe('asset-1:T1110.001:detection:SIEM:scenario-1:SIEM');
    expect(rows[0].provenance?.campaign?.id).toBe('scenario-1');
  });

  it('sends one message per control an XDR verdict stands for, and one with no control for an unknown platform type', () => {
    const xdr = buildExpectationMessages({
      ...baseParams,
      relevant: [expectation({ inject_expectation_status: 'FAILED', inject_expectation_results: [{ sourceId: 'x', sourcePlatform: 'XDR', score: 100 }] })],
    });
    const unknown = buildExpectationMessages({
      ...baseParams,
      relevant: [expectation({ inject_expectation_status: 'FAILED', inject_expectation_results: [{ sourceId: 'x', sourcePlatform: 'CASB', score: 0 }] })],
    });

    expect(xdr.map((row) => row.test?.control)).toEqual(['EDR', 'NDR', 'SEG']);
    expect(xdr.map((row) => row.id)).toEqual([
      'asset-1:T1110.001:detection:XDR:scenario-1:EDR',
      'asset-1:T1110.001:detection:XDR:scenario-1:NDR',
      'asset-1:T1110.001:detection:XDR:scenario-1:SEG',
    ]);
    expect(unknown.map((row) => row.test?.control)).toEqual([null]);
    expect(unknown[0].id).toBe('asset-1:T1110.001:detection:CASB:scenario-1');
  });

  it('dates the message by exerciseUpdatedAt when provided', () => {
    const rows = buildExpectationMessages({ ...baseParams, exerciseUpdatedAt: '2026-02-01T08:00:00Z', relevant: [expectation()] });
    expect(rows[0].observedAt).toEqual(new Date('2026-02-01T08:00:00Z'));
  });

  it('falls back to the current date when exerciseUpdatedAt is null', () => {
    const before = new Date();
    const rows = buildExpectationMessages({ ...baseParams, exerciseUpdatedAt: null, relevant: [expectation()] });
    expect(new Date(rows[0].observedAt ?? 0).getTime()).toBeGreaterThanOrEqual(before.getTime());
  });
});

describe('buildCveMessages', () => {
  const baseParams = {
    linkTo,
    heldCves: new Set(['CVE-2024-1234']),
    cveAssetIdMap: new Map([['asset-1', 'sa-1']]),
  };
  const rawRow = {
    cveIdentifier: 'CVE-2024-1234',
    supportingAssetId: 'asset-1',
    findingId: 'finding-1',
    injectId: 'inject-1',
    simulationId: 'ex-1' as string | null,
    simulationName: null as string | null,
    findingUpdatedAt: null as string | null,
  };

  it('skips rows whose CVE OpenCRQ does not hold', () => {
    const rows = buildCveMessages({ ...baseParams, heldCves: new Set(), rawCveRows: [rawRow] });
    expect(rows).toHaveLength(0);
  });

  it('skips rows whose asset could not be resolved to a UUID', () => {
    const rows = buildCveMessages({ ...baseParams, cveAssetIdMap: new Map(), rawCveRows: [rawRow] });
    expect(rows).toHaveLength(0);
  });

  it('sends an open CVE scoped by the OpenAEV asset, with a link to its finding', () => {
    const rows = buildCveMessages({ ...baseParams, rawCveRows: [rawRow] });
    expect(rows).toEqual([
      expect.objectContaining({
        asset: { assetId: 'sa-1' },
        kind: 'vulnerability',
        subject: { code: 'CVE-2024-1234' },
        status: 'open',
        scope: 'asset-1',
        provenance: { link: 'https://openaev.example.com/tenant-1/admin/findings?open=finding-1' },
        // Stable across replays, unlike the finding id OpenAEV rebuilds with every inject.
        id: 'asset-1:CVE-2024-1234',
      }),
    ]);
    expect(parsed(rows[0])).toHaveProperty('message');
  });

  it('dates the message by findingUpdatedAt when provided', () => {
    const rows = buildCveMessages({ ...baseParams, rawCveRows: [{ ...rawRow, findingUpdatedAt: '2026-03-10T12:00:00Z' }] });
    expect(rows[0].observedAt).toEqual(new Date('2026-03-10T12:00:00Z'));
  });

  it('falls back to the current date when findingUpdatedAt is null', () => {
    const before = new Date();
    const rows = buildCveMessages({ ...baseParams, rawCveRows: [rawRow] });
    expect(new Date(rows[0].observedAt ?? 0).getTime()).toBeGreaterThanOrEqual(before.getTime());
  });
});
