import { describe, expect, it } from 'vitest';
import type { MisconfigurationKind } from '@app/module';
import type { OpenaevExecutionTrace, OpenaevInjectDetail, OpenaevInjectFinding, TlsPqcInjectRun } from './openaev-tls-pqc';
import {
  assetsCheckedBy,
  buildTlsPqcEvidenceRows,
  candidateAssetsOf,
  latestRunPerAssetGroup,
  latestTlsPqcRunPerAsset,
  parseTlsPqcFindingValue,
  tlsPqcDefectKindsOf,
  tlsPqcRunTestedAsset,
  tlsPqcVerdictOf,
  toTlsPqcInjectRun,
  unrecognisedTlsPqcFindingsOf,
} from './openaev-tls-pqc';

const finding = (value: string, assetIds: Array<string>, id = 'finding-1'): OpenaevInjectFinding => ({
  finding_id: id,
  finding_type: 'vulnerability',
  finding_value: value,
  finding_assets: assetIds.map((assetId) => ({ asset_id: assetId })),
});

const inject = (overrides: Partial<OpenaevInjectDetail> = {}): OpenaevInjectDetail => ({
  inject_id: 'inject-1',
  inject_exercise: 'simulation-1',
  inject_injector_contract: { injector_contract_injector_type: 'openaev_tls_pqc' },
  inject_status: { status_name: 'SUCCESS', tracking_end_date: '2026-12-01T10:00:00Z' },
  inject_assets: ['asset-a'],
  inject_asset_groups: [],
  ...overrides,
});

const run = (overrides: Partial<TlsPqcInjectRun> = {}): TlsPqcInjectRun => ({
  injectId: 'inject-1',
  simulationId: null,
  finishedAt: new Date('2026-12-01T10:00:00Z'),
  failed: false,
  targetAssetIds: [],
  targetAssetGroupIds: [],
  findings: [],
  ...overrides,
});

describe('parseTlsPqcFindingValue', () => {
  it.each([
    ['example.com:443: TLS handshake failed (no answer) [handshake failed]', 'handshake_failed', 443],
    ['example.com:443: hybrid post-quantum key exchange X25519MLKEM768 not negotiated (group x25519): traffic is exposed to harvest now, decrypt later [no hybrid key exchange]', 'no_hybrid_key_exchange', 443],
    ['example.com:8443: legacy protocol TLSv1 accepted [legacy protocol]', 'legacy_protocol', 8443],
    ['example.com:443: TLS 1.3 not supported [no TLS 1.3]', 'no_tls13', 443],
    ['example.com:443: CA certificate \'Root [R1]\' uses an ECDSA P-256 key, distrusted by Chrome from 2026-04-15 [CA on P-256]', 'ca_on_p256', 443],
    ['example.com:443: certificate \'leaf\' key RSA 2048 bits is below the RSA 3072 transition floor [key below transition floor]', 'key_below_transition_floor', 443],
    ['[2001:db8::1]:993: not checked (scan time limit reached) [not checked]', 'not_checked', 993],
  ])('reads the kind and the port of %s', (value, kind, port) => {
    expect(parseTlsPqcFindingValue(value)).toMatchObject({ kind, port });
  });

  it('keeps the injector sentence without its bracketed kind', () => {
    expect(parseTlsPqcFindingValue('example.com:443: TLS 1.3 not supported [no TLS 1.3]')?.line).toBe('example.com:443: TLS 1.3 not supported');
  });

  it('reads no port from a line that does not open on an endpoint', () => {
    expect(parseTlsPqcFindingValue('TLS 1.3 not supported [no TLS 1.3]')).toMatchObject({ kind: 'no_tls13', port: null });
  });

  it.each([
    ['CVE-2024-1234 [open]'],
    ['example.com:443: post-quantum ready [post-quantum ready]'],
    ['example.com:443: post-quantum ready (X25519MLKEM768 negotiated, TLSv1.3 only, chain passes)'],
    ['no bracket at all'],
    [''],
  ])('reads no defect of the check in %j', (value) => {
    expect(parseTlsPqcFindingValue(value)).toBeNull();
  });

  // The injector since injectors #599: exposures are `cve` findings named by an id, weaknesses and
  // notes carry the line alone (live on ctem.oaev 6 Dec 2026: `text` values with no bracket).
  it.each([
    ['TLS-PQC-CLASSICAL-KEY-EXCHANGE', 'no_hybrid_key_exchange'],
    ['TLS-PQC-LEGACY-PROTOCOL', 'legacy_protocol'],
    ['tls-pqc-classical-key-exchange', 'no_hybrid_key_exchange'],
  ])('reads the exposure %s of a cve finding, with no port', (value, kind) => {
    expect(parseTlsPqcFindingValue(value, 'cve')).toEqual({ kind, port: null, line: value });
    expect(parseTlsPqcFindingValue(value, 'CVE')?.kind).toBe(kind);
  });

  it('reads an exposure id only from a cve finding', () => {
    expect(parseTlsPqcFindingValue('TLS-PQC-CLASSICAL-KEY-EXCHANGE', 'text')).toBeNull();
    expect(parseTlsPqcFindingValue('CVE-2024-1234', 'cve')).toBeNull();
  });

  it.each([
    ['www.filigran.io:443: certificate \'www.filigran.io\' key RSA 2048 bits is below the RSA 3072 transition floor', 'text', 'key_below_transition_floor', 443],
    ['api.example.com:8443: certificate \'CN=api\' is weak: signed with sha1WithRSAEncryption', 'weakness', 'weak_certificate', 8443],
    ['api.example.com:443: certificate \'CN=api\' is weak: expired on 2026-01-01, RSA 1024 bits', 'weakness', 'weak_certificate', 443],
    ['example.com:443: TLS 1.3 not supported', 'text', 'no_tls13', 443],
    ['example.com:443: CA certificate \'WE2\' uses an ECDSA P-256 key, distrusted by Chrome from 2027-03-15', 'text', 'ca_on_p256', 443],
    ['[2001:db8::1]:993: not checked (scan time limit reached)', 'text', 'not_checked', 993],
    ['example.com:443: TLS handshake failed (no answer)', 'text', 'handshake_failed', 443],
    ['example.com:443: legacy protocol TLSv1.1 accepted', 'text', 'legacy_protocol', 443],
    ['example.com:443: hybrid post-quantum key exchange X25519MLKEM768 not negotiated (group x25519): traffic is exposed to harvest now, decrypt later', 'text', 'no_hybrid_key_exchange', 443],
  ])('reads the line %s of a %s finding by its wording', (value, findingType, kind, port) => {
    expect(parseTlsPqcFindingValue(value, findingType)).toEqual({ kind, port, line: value });
  });

  it('reads a weakness with the same wording whatever the finding type says', () => {
    expect(parseTlsPqcFindingValue('a.example:443: certificate \'a\' is weak: signed with md5WithRSAEncryption')?.kind).toBe('weak_certificate');
  });

  it('reads no defect from a line of another wording', () => {
    expect(parseTlsPqcFindingValue('example.com:443: something else entirely', 'text')).toBeNull();
  });
});

describe('toTlsPqcInjectRun', () => {
  it('reads a finished tls-pqc inject with its finish date, its simulation and its targets', () => {
    expect(toTlsPqcInjectRun(inject({ inject_asset_groups: ['group-1'] }), [])).toEqual({
      injectId: 'inject-1',
      simulationId: 'simulation-1',
      finishedAt: new Date('2026-12-01T10:00:00Z'),
      failed: false,
      targetAssetIds: ['asset-a'],
      targetAssetGroupIds: ['group-1'],
      findings: [],
    });
  });

  it('recognises the check by its contract, never by anything else', () => {
    expect(toTlsPqcInjectRun(inject({ inject_injector_contract: { injector_contract_injector_type: 'openaev_nmap' } }), [])).toBeNull();
    expect(toTlsPqcInjectRun(inject({ inject_injector_contract: null }), [])).toBeNull();
  });

  it.each(['PENDING', 'EXECUTING', 'QUEUING', 'DRAFT'])('reads no run from an inject still %s', (statusName) => {
    expect(toTlsPqcInjectRun(inject({ inject_status: { status_name: statusName, tracking_end_date: '2026-12-01T10:00:00Z' } }), [])).toBeNull();
  });

  it('reads no run from an inject with no end date', () => {
    expect(toTlsPqcInjectRun(inject({ inject_status: { status_name: 'SUCCESS', tracking_end_date: null } }), [])).toBeNull();
  });

  it('marks an inject in error as failed', () => {
    expect(toTlsPqcInjectRun(inject({ inject_status: { status_name: 'ERROR', tracking_end_date: '2026-12-01T10:00:00Z' } }), [])?.failed).toBe(true);
  });
});

describe('candidateAssetsOf', () => {
  it('names the assets targeted directly, through a group as it is now, and any asset reported on', () => {
    const candidates = candidateAssetsOf(run({
      targetAssetIds: ['asset-a'],
      targetAssetGroupIds: ['group-1'],
      findings: [finding('x:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-d'])],
    }), new Map([['group-1', ['asset-b', 'asset-c']]]));

    expect([...candidates].sort()).toEqual(['asset-a', 'asset-b', 'asset-c', 'asset-d']);
  });
});

describe('latestRunPerAssetGroup', () => {
  it('keeps, per group, the run that targeted it and finished last', () => {
    const older = run({ injectId: 'inject-old', finishedAt: new Date('2026-11-01T00:00:00Z'), targetAssetGroupIds: ['group-1', 'group-2'] });
    const newer = run({ injectId: 'inject-new', finishedAt: new Date('2026-12-01T00:00:00Z'), targetAssetGroupIds: ['group-1'] });

    expect(latestRunPerAssetGroup([newer, older])).toEqual(new Map([['group-1', 'inject-new'], ['group-2', 'inject-old']]));
  });
});

describe('assetsCheckedBy', () => {
  const groupMembers = new Map([['group-1', ['asset-b', 'asset-c']]]);
  const context = { groupMembers, tracedAssetIds: new Set<string>(), latestRunByGroup: new Map([['group-1', 'inject-1']]) };

  it('deduces from a run with no trace the assets it targeted directly, through its group, and any asset it reported on', () => {
    const checked = assetsCheckedBy(run({
      targetAssetIds: ['asset-a'],
      targetAssetGroupIds: ['group-1'],
      findings: [finding('x:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-d'])],
    }), context);

    expect([...checked].sort()).toEqual(['asset-a', 'asset-b', 'asset-c', 'asset-d']);
  });

  it('credits no group member to a run with no trace that a later run of the group replaced, since the group may have grown since', () => {
    const checked = assetsCheckedBy(run({ targetAssetIds: ['asset-a'], targetAssetGroupIds: ['group-1'] }), {
      ...context,
      latestRunByGroup: new Map([['group-1', 'inject-2']]),
    });

    expect([...checked]).toEqual(['asset-a']);
  });

  it('counts only the assets a run with traces left one on, and those it reported on', () => {
    const checked = assetsCheckedBy(run({
      targetAssetIds: ['asset-a'],
      targetAssetGroupIds: ['group-1'],
      findings: [finding('x:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-d'])],
    }), { ...context, tracedAssetIds: new Set(['asset-b']) });

    expect([...checked].sort()).toEqual(['asset-b', 'asset-d']);
  });

  it('counts only the assets an inject in error reported on, since it may have checked nothing', () => {
    const checked = assetsCheckedBy(run({
      failed: true,
      targetAssetIds: ['asset-a', 'asset-b'],
      findings: [finding('x:443: TLS handshake failed (no answer) [handshake failed]', ['asset-b'])],
    }), { ...context, tracedAssetIds: new Set(['asset-a']) });

    expect([...checked]).toEqual(['asset-b']);
  });

  it('counts no asset for a manual target, whose finding has none', () => {
    expect(assetsCheckedBy(run({ findings: [finding('x:443: TLS 1.3 not supported [no TLS 1.3]', [])] }), context).size).toBe(0);
  });
});

describe('latestTlsPqcRunPerAsset', () => {
  it('keeps, per asset, the run that finished last among those that checked it', () => {
    const older = run({ injectId: 'inject-old', finishedAt: new Date('2026-11-01T00:00:00Z') });
    const newer = run({ injectId: 'inject-new', finishedAt: new Date('2026-12-01T00:00:00Z') });

    const latest = latestTlsPqcRunPerAsset([newer, older], new Map([['inject-old', new Set(['asset-a', 'asset-b'])], ['inject-new', new Set(['asset-a'])]]));

    expect(latest.get('asset-a')?.injectId).toBe('inject-new');
    expect(latest.get('asset-b')?.injectId).toBe('inject-old');
  });

  it('settles two runs finished at the same instant by their inject id, whatever their order', () => {
    const a = run({ injectId: 'inject-a' });
    const b = run({ injectId: 'inject-b' });
    const checked = new Map([['inject-a', new Set(['asset-a'])], ['inject-b', new Set(['asset-a'])]]);

    expect(latestTlsPqcRunPerAsset([a, b], checked).get('asset-a')?.injectId).toBe('inject-b');
    expect(latestTlsPqcRunPerAsset([b, a], checked).get('asset-a')?.injectId).toBe('inject-b');
  });
});

describe('buildTlsPqcEvidenceRows', () => {
  const build = (findings: Array<OpenaevInjectFinding>) => buildTlsPqcEvidenceRows({
    run: run({ injectId: 'inject-9', simulationId: 'simulation-9', findings }),
    openaevAssetId: 'asset-a',
    supportingAssetId: 'sa-a',
    connectorId: 'connector-1',
  });

  it('writes a misconfiguration on the asset, with its kind, its port, the check, the inject and when it ran', () => {
    expect(build([finding('example.com:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-a'], 'finding-7')])).toEqual([expect.objectContaining({
      supportingAssetId: 'sa-a',
      cveId: null,
      mitreTechniqueId: null,
      expectationType: null,
      misconfigurationCheck: 'tls-pqc',
      misconfigurationKind: 'no_tls13',
      misconfigurationPort: 443,
      isExposed: true,
      evaluatedAt: new Date('2026-12-01T10:00:00Z'),
      sourceSimulationId: 'simulation-9',
      sourceInjectId: 'inject-9',
      connectorId: 'connector-1',
      sourceFindingId: 'asset-a:tls-pqc:no_tls13:443',
      externalReference: 'finding-7',
      scope: 'tls-pqc:asset-a',
      reason: 'example.com:443: TLS 1.3 not supported',
    })]);
  });

  it('keys a finding on what stays the same from one run to the next, never on its OpenAEV id', () => {
    const [first] = build([finding('example.com:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-a'], 'finding-1')]);
    const [second] = build([finding('example.com:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-a'], 'finding-2')]);

    expect(second.sourceFindingId).toBe(first.sourceFindingId);
  });

  it('writes one row per kind and port', () => {
    const rows = build([
      finding('example.com:443: legacy protocol TLSv1 accepted [legacy protocol]', ['asset-a'], 'f-1'),
      finding('example.com:443: legacy protocol TLSv1.1 accepted [legacy protocol]', ['asset-a'], 'f-2'),
      finding('example.com:8443: legacy protocol TLSv1 accepted [legacy protocol]', ['asset-a'], 'f-3'),
    ]);

    expect(rows.map((row) => [row.misconfigurationKind, row.misconfigurationPort])).toEqual([['legacy_protocol', 443], ['legacy_protocol', 8443]]);
  });

  it('writes the weakness, the notes and the exposures of the current injector', () => {
    const rows = build([
      { finding_id: 'w-1', finding_type: 'weakness', finding_value: 'api.example.com:443: certificate \'CN=api\' is weak: signed with sha1WithRSAEncryption', finding_assets: [{ asset_id: 'asset-a' }] },
      { finding_id: 'n-1', finding_type: 'text', finding_value: 'api.example.com:443: certificate \'CN=api\' key RSA 2048 bits is below the RSA 3072 transition floor', finding_assets: [{ asset_id: 'asset-a' }] },
      { finding_id: 'e-1', finding_type: 'cve', finding_value: 'TLS-PQC-LEGACY-PROTOCOL', finding_assets: [{ asset_id: 'asset-a' }] },
    ]);

    expect(rows.map((row) => [row.misconfigurationKind, row.misconfigurationPort, row.externalReference])).toEqual([
      ['weak_certificate', 443, 'w-1'],
      ['key_below_transition_floor', 443, 'n-1'],
      ['legacy_protocol', null, 'e-1'],
    ]);
    expect(rows[0].reason).toBe('api.example.com:443: certificate \'CN=api\' is weak: signed with sha1WithRSAEncryption');
  });

  it('leaves out the findings of another asset, the ready line and an empty value', () => {
    expect(build([
      finding('example.com:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-b']),
      finding('example.com:443: X25519MLKEM768 negotiated [post-quantum ready]', ['asset-a']),
      finding('  ', ['asset-a']),
    ])).toEqual([]);
  });

  it('keeps the lines it does not recognise as one row of the asset holding them, beside its defects', () => {
    const rows = build([
      finding('example.com:443: hybrid key agreement missing', ['asset-a'], 'u-2'),
      finding('example.com:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-a'], 'd-1'),
      finding('CVE-2024-1234 [open]', ['asset-a'], 'u-1'),
      finding('example.com:443: hybrid key agreement missing', ['asset-a'], 'u-3'),
    ]);

    expect(rows.map((row) => [row.misconfigurationKind, row.misconfigurationPort, row.externalReference])).toEqual([
      ['no_tls13', 443, 'd-1'],
      ['unrecognised_line', null, 'u-1'],
    ]);
    expect(rows[1].sourceFindingId).toBe('asset-a:tls-pqc:unrecognised_line:');
    expect(rows[1].reason).toBe('CVE-2024-1234 [open]\nexample.com:443: hybrid key agreement missing');
  });

  it('names the unrecognised row after the finding of its smallest line, whatever order the run lists them in', () => {
    const findings = [
      finding('example.com:443: hybrid key agreement missing', ['asset-a'], 'u-2'),
      finding('CVE-2024-1234 [open]', ['asset-a'], 'u-9'),
      finding('CVE-2024-1234 [open]', ['asset-a'], 'u-1'),
    ];
    const references = [findings, findings.toReversed()].map((listed) => build(listed).map((row) => row.externalReference));

    expect(references).toEqual([['u-1'], ['u-1']]);
  });

  it('never counts an unrecognised line among the defects a verdict reads', () => {
    const unknown = run({ findings: [finding('example.com:443: hybrid key agreement missing', ['asset-a'])] });

    expect(tlsPqcDefectKindsOf(unknown, 'asset-a')).toEqual([]);
    expect(tlsPqcVerdictOf(unknown, 'asset-a', [], new Set<MisconfigurationKind>(['unrecognised_line']))).toEqual({ verdict: 'skipped', source: 'deduction' });
  });
});

describe('tlsPqcRunTestedAsset', () => {
  const trace = (status: string, message: string): OpenaevExecutionTrace => ({ execution_status: status, execution_message: message, execution_action: 'EXECUTION' });
  const checked = trace('WARNING', 'a.example (asset a): not post-quantum ready (a.example:443)');
  const notScanned = trace('WARNING', 'a.example: not scanned, no hostname (target property hostname)');
  const errored = trace('ERROR', 'a.example: connection refused');
  const reported = finding('a.example:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-a']);

  it('reads an asset as tested from a trace that checked it, or from the targeting when the run left no trace', () => {
    expect(tlsPqcRunTestedAsset(run(), 'asset-a', [checked])).toBe(true);
    expect(tlsPqcRunTestedAsset(run(), 'asset-a', [])).toBe(true);
  });

  it('reads an asset a trace says was not tested, and that the run reported nothing on, as untested', () => {
    expect(tlsPqcRunTestedAsset(run(), 'asset-a', [notScanned])).toBe(false);
    expect(tlsPqcRunTestedAsset(run(), 'asset-a', [errored])).toBe(false);
    expect(tlsPqcRunTestedAsset(run(), 'asset-a', [checked, notScanned])).toBe(false);
    expect(tlsPqcRunTestedAsset(run({ findings: [reported] }), 'asset-b', [notScanned])).toBe(false);
  });

  it('reads an asset the run reported a finding on as tested, whatever its traces', () => {
    expect(tlsPqcRunTestedAsset(run({ findings: [reported] }), 'asset-a', [notScanned])).toBe(true);
  });
});

describe('tlsPqcVerdictOf', () => {
  const trace = (status: string, message: string): OpenaevExecutionTrace => ({ execution_status: status, execution_message: message, execution_action: 'EXECUTION' });
  const ready = trace('EXECUTED', 'letsencrypt.org (asset letsencrypt.org): post-quantum ready (letsencrypt.org:443)');
  const notReady = trace('WARNING', 'www.google.com (asset www.google.com): not post-quantum ready (www.google.com:443)');
  const skippedTrace = trace('WARNING', 'web-02: not scanned, seen IP 127.0.0.1 is loopback (target property seen_ip)');
  const on = (value: string) => finding(value, ['asset-a']);
  const noHybrid = on('github.com:443: hybrid post-quantum key exchange X25519MLKEM768 not negotiated (group unknown): traffic is exposed to harvest now, decrypt later [no hybrid key exchange]');
  const handshakeFailed = on('a.example:443: TLS handshake failed (no answer) [handshake failed]');
  const otherDefects = [
    on('www.google.com:443: legacy protocol TLSv1 accepted [legacy protocol]'),
    on('www.google.com:443: TLS 1.3 not supported [no TLS 1.3]'),
    on('www.google.com:443: CA certificate \'WE2\' uses an ECDSA P-256 key, distrusted by Chrome from 2027-03-15 [CA on P-256]'),
    on('www.google.com:443: certificate \'leaf\' key ECDSA P-256 is below the transition floor [key below transition floor]'),
  ];
  const notChecked = on('a.example:993: not checked (scan time limit reached) [not checked]');
  const COUNTED: ReadonlySet<MisconfigurationKind> = new Set(['no_hybrid_key_exchange']);

  it('reads skipped, never passed, an asset with a finding of unknown wording', () => {
    const reworded = on('a.example:443: hybrid key agreement missing');
    expect(tlsPqcVerdictOf(run({ findings: [reworded] }), 'asset-a', [ready], COUNTED)).toEqual({ verdict: 'skipped', source: 'trace' });
    expect(unrecognisedTlsPqcFindingsOf(run({ findings: [reworded] }), 'asset-a')).toEqual(['a.example:443: hybrid key agreement missing']);
  });

  it('reads skipped a warning trace that no reported defect explains, whatever its wording', () => {
    const reworded = trace('WARNING', 'a.example (asset a): skipped, no target value (target property x)');
    expect(tlsPqcVerdictOf(run(), 'asset-a', [reworded], COUNTED)).toEqual({ verdict: 'skipped', source: 'trace' });
  });

  it('reads passed on an asset the trace says was checked and that has no key exchange defect, whatever its other defects', () => {
    expect(tlsPqcVerdictOf(run({ findings: otherDefects }), 'asset-a', [ready], COUNTED)).toEqual({ verdict: 'passed', source: 'trace' });
    expect(tlsPqcVerdictOf(run({ findings: otherDefects }), 'asset-a', [notReady], COUNTED)).toEqual({ verdict: 'passed', source: 'trace' });
  });

  it('reads failed on a checked asset with a kind the rules count, whatever its trace', () => {
    expect(tlsPqcVerdictOf(run({ findings: [noHybrid, ...otherDefects] }), 'asset-a', [notReady], COUNTED)).toEqual({ verdict: 'failed', source: 'trace' });
  });

  it('reads a failed handshake as untested unless a rule counts it', () => {
    expect(tlsPqcVerdictOf(run({ findings: [handshakeFailed] }), 'asset-a', [ready], COUNTED)).toEqual({ verdict: 'skipped', source: 'trace' });
    expect(tlsPqcVerdictOf(run({ findings: [handshakeFailed] }), 'asset-a', [], COUNTED)).toEqual({ verdict: 'skipped', source: 'deduction' });
    expect(tlsPqcVerdictOf(run({ findings: [handshakeFailed] }), 'asset-a', [ready], new Set(['handshake_failed']))).toEqual({ verdict: 'failed', source: 'trace' });
  });

  it('reads a defect no rule counts as leaving the verdict alone', () => {
    expect(tlsPqcVerdictOf(run({ findings: [noHybrid] }), 'asset-a', [notReady], new Set())).toEqual({ verdict: 'passed', source: 'trace' });
    expect(tlsPqcVerdictOf(run({ findings: otherDefects }), 'asset-a', [ready], new Set(['legacy_protocol']))).toEqual({ verdict: 'failed', source: 'trace' });
  });

  it('reads the executed status of an OpenAEV that still calls it a success', () => {
    expect(tlsPqcVerdictOf(run(), 'asset-a', [trace('SUCCESS', 'a.example (asset a): post-quantum ready')], COUNTED))
      .toEqual({ verdict: 'passed', source: 'trace' });
  });

  it('reads skipped from the trace of an asset with no target value or in error', () => {
    expect(tlsPqcVerdictOf(run({ findings: otherDefects }), 'asset-a', [skippedTrace], COUNTED)).toEqual({ verdict: 'skipped', source: 'trace' });
    expect(tlsPqcVerdictOf(run(), 'asset-a', [trace('ERROR', 'a.example: connection refused')], COUNTED)).toEqual({ verdict: 'skipped', source: 'trace' });
  });

  it('reads failed on a counted kind even when a trace says the asset was not tested', () => {
    expect(tlsPqcVerdictOf(run({ findings: [noHybrid] }), 'asset-a', [trace('ERROR', 'a.example: connection reset')], COUNTED)).toEqual({ verdict: 'failed', source: 'trace' });
    expect(tlsPqcVerdictOf(run({ findings: [noHybrid, handshakeFailed] }), 'asset-a', [skippedTrace], COUNTED)).toEqual({ verdict: 'failed', source: 'trace' });
  });

  it('never reads passed on an asset with a port not checked, whatever its trace', () => {
    expect(tlsPqcVerdictOf(run({ findings: [notChecked] }), 'asset-a', [ready], COUNTED)).toEqual({ verdict: 'skipped', source: 'trace' });
    expect(tlsPqcVerdictOf(run({ findings: [notChecked, ...otherDefects] }), 'asset-a', [notReady], COUNTED)).toEqual({ verdict: 'skipped', source: 'trace' });
  });

  it('deduces checked from the targeting when there is no trace, failed on a counted kind only', () => {
    expect(tlsPqcVerdictOf(run({ findings: [noHybrid] }), 'asset-a', [], COUNTED)).toEqual({ verdict: 'failed', source: 'deduction' });
    expect(tlsPqcVerdictOf(run({ findings: otherDefects }), 'asset-a', [], COUNTED)).toEqual({ verdict: 'passed', source: 'deduction' });
    expect(tlsPqcVerdictOf(run({ findings: [noHybrid] }), 'asset-b', [], COUNTED)).toEqual({ verdict: 'passed', source: 'deduction' });
  });

  it('deduces skipped from a not checked finding, unless another port of the asset has a counted kind', () => {
    expect(tlsPqcVerdictOf(run({ findings: [notChecked] }), 'asset-a', [], COUNTED)).toEqual({ verdict: 'skipped', source: 'deduction' });
    expect(tlsPqcVerdictOf(run({ findings: [notChecked, noHybrid] }), 'asset-a', [], COUNTED)).toEqual({ verdict: 'failed', source: 'deduction' });
  });

  it('reads failed on a classical key exchange exposure of the current injector, a cve finding with no bracket', () => {
    const exposure: OpenaevInjectFinding = { finding_id: 'e-1', finding_type: 'cve', finding_value: 'TLS-PQC-CLASSICAL-KEY-EXCHANGE', finding_assets: [{ asset_id: 'asset-a' }] };
    const note: OpenaevInjectFinding = { finding_id: 'n-1', finding_type: 'text', finding_value: 'a.example:443: TLS 1.3 not supported', finding_assets: [{ asset_id: 'asset-a' }] };
    expect(tlsPqcVerdictOf(run({ findings: [exposure, note] }), 'asset-a', [notReady], COUNTED)).toEqual({ verdict: 'failed', source: 'trace' });
    expect(tlsPqcVerdictOf(run({ findings: [note] }), 'asset-a', [], COUNTED)).toEqual({ verdict: 'passed', source: 'deduction' });
  });

  it('reads skipped from a not checked note of the current injector', () => {
    const note: OpenaevInjectFinding = { finding_id: 'n-2', finding_type: 'text', finding_value: 'a.example:993: not checked (scan time limit reached)', finding_assets: [{ asset_id: 'asset-a' }] };
    expect(tlsPqcVerdictOf(run({ findings: [note] }), 'asset-a', [], COUNTED)).toEqual({ verdict: 'skipped', source: 'deduction' });
  });

  it('reads an inject-level trace as no word on the asset', () => {
    expect(tlsPqcVerdictOf(run(), 'asset-a', [trace('INFO', 'a.example: 1 target(s) in one run')], COUNTED)).toEqual({ verdict: 'passed', source: 'deduction' });
  });
});
