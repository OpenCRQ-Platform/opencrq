import { describe, expect, it } from 'vitest';
import type { ObservationMessage } from '@app/module';
import { parseObservationMessage } from '@app/module';
import type { OpenaevExecutionTrace, OpenaevInjectDetail, OpenaevInjectFinding, TlsPqcEndpoint, TlsPqcInjectRun } from './openaev-tls-pqc';
import { openaevLinker } from './openaev-mapping-utils';
import {
  assetsCheckedBy,
  buildTlsPqcMessages,
  candidateAssetsOf,
  findingAssetIdsOf,
  latestRunPerAssetGroup,
  latestTlsPqcRunPerAsset,
  openaevInjectFindingSchema,
  parseTlsPqcFindingValue,
  tlsPqcEndpointsOf,
  tlsPqcRunTestedAsset,
  toTlsPqcInjectRun,
} from './openaev-tls-pqc';

// The fixtures name assets by short labels, where a message names an OpenCRQ asset by its UUID.
const parsed = (message: ObservationMessage) => parseObservationMessage({ ...message, asset: { assetId: '0193f2a0-0000-7000-8000-000000000001' } });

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
  simulationName: null,
  finishedAt: new Date('2026-12-01T10:00:00Z'),
  failed: false,
  targetAssetIds: [],
  targetAssetGroupIds: [],
  findings: [],
  endpoints: null,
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
  it('reads a finished tls-pqc inject with its finish date, its simulation, its targets and its report', () => {
    const endpoints = [{ openaevAssetId: 'asset-a', port: 443, reachable: true, hybridKeyExchange: true, acceptedVersions: ['TLSv1.3'] }];
    expect(toTlsPqcInjectRun(inject({ inject_asset_groups: ['group-1'] }), [], endpoints, 'Weekly TLS run')).toEqual({
      injectId: 'inject-1',
      simulationId: 'simulation-1',
      simulationName: 'Weekly TLS run',
      finishedAt: new Date('2026-12-01T10:00:00Z'),
      failed: false,
      targetAssetIds: ['asset-a'],
      targetAssetGroupIds: ['group-1'],
      findings: [],
      endpoints,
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

describe('findingAssetIdsOf', () => {
  it('reads the asset of a finding as an OpenAEV since its findings rework serves it, ignoring the deprecated list beside it', () => {
    expect(findingAssetIdsOf({ finding_id: 'f', finding_asset: { asset_id: 'asset-a' }, finding_assets: [{ asset_id: 'asset-z' }] })).toEqual(['asset-a']);
  });

  it('reads a finding on no asset as on none, never falling back to the deprecated list', () => {
    expect(findingAssetIdsOf({ finding_id: 'f', finding_asset: null, finding_assets: [{ asset_id: 'asset-z' }] })).toEqual([]);
  });

  it('reads the assets of an older OpenAEV that serves only the deprecated list', () => {
    expect(findingAssetIdsOf({ finding_id: 'f', finding_assets: [{ asset_id: 'asset-a' }, { asset_id: 'asset-b' }] })).toEqual(['asset-a', 'asset-b']);
    expect(findingAssetIdsOf({ finding_id: 'f' })).toEqual([]);
  });

  it('parses both shapes from the search route', () => {
    expect(findingAssetIdsOf(openaevInjectFindingSchema.parse({ finding_id: 'f', finding_asset: { asset_id: 'asset-a', asset_name: 'a' } }))).toEqual(['asset-a']);
    expect(findingAssetIdsOf(openaevInjectFindingSchema.parse({ finding_id: 'f', finding_assets: [{ asset_id: 'asset-b' }] }))).toEqual(['asset-b']);
  });
});

describe('tlsPqcEndpointsOf', () => {
  const report = (endpoints: Array<Record<string, unknown>>) => JSON.stringify({ endpoints, not_checked: [], by_asset: {} });

  it('reads the endpoints of the newest trace carrying the injector report, a JSON string or an object', () => {
    expect(tlsPqcEndpointsOf({
      status_main_traces: [
        { execution_time: '2026-12-01T10:00:00Z', execution_structured_output: { action_output: report([{ asset_id: 'asset-a', port: 8443, reachable: true, negotiated_group: 'x25519', accepted_versions: ['TLSv1.2'] }]) } },
        { execution_time: '2026-12-01T10:05:00Z', execution_structured_output: { action_output: { endpoints: [{ asset_id: 'asset-a', port: 443, reachable: true, negotiated_group: 'X25519MLKEM768', accepted_versions: ['TLSv1.3'] }] } } },
        { execution_time: '2026-12-01T10:06:00Z', execution_structured_output: { findings: [] } },
      ],
    })).toEqual([{ openaevAssetId: 'asset-a', port: 443, reachable: true, hybridKeyExchange: true, acceptedVersions: ['TLSv1.3'] }]);
  });

  it('reads no report from an OpenAEV whose traces carry no structured output', () => {
    expect(tlsPqcEndpointsOf({ status_main_traces: [{ execution_time: '2026-12-01T10:00:00Z' }] })).toBeNull();
    expect(tlsPqcEndpointsOf({})).toBeNull();
  });

  it('prefers the injector own word on the key exchange over the group name', () => {
    expect(tlsPqcEndpointsOf({ status_main_traces: [{ execution_structured_output: { action_output: report([{ asset_id: 'a', port: 443, reachable: true, hybrid_pqc: false, negotiated_group: 'X25519MLKEM768' }]) } }] }))
      .toEqual([expect.objectContaining({ hybridKeyExchange: false })]);
  });
});

describe('buildTlsPqcMessages', () => {
  const LINK = 'https://openaev.example.com/tenant-1/admin/simulations/simulation-9/injects/inject-9';
  const build = (findings: Array<OpenaevInjectFinding>, endpoints: TlsPqcInjectRun['endpoints'] = null) => buildTlsPqcMessages({
    run: run({ injectId: 'inject-9', simulationId: 'simulation-9', simulationName: 'Weekly TLS run', findings, endpoints }),
    linkTo: openaevLinker('https://openaev.example.com', 'tenant-1'),
    openaevAssetId: 'asset-a',
    supportingAssetId: 'sa-a',
  });
  const kindOf = (message: ObservationMessage) => message.id.split(':')[2];
  const portOf = (message: ObservationMessage) => message.metadata?.find((entry) => entry.label === 'Port')?.value ?? null;
  const failed = (message: ObservationMessage) => message.result === 'fail' || message.kind === 'misconfiguration';
  const endpoint = (port: number, overrides: Partial<TlsPqcEndpoint> = {}): TlsPqcEndpoint => ({
    openaevAssetId: 'asset-a', port, reachable: true, hybridKeyExchange: true, acceptedVersions: ['TLSv1.3'], ...overrides,
  });
  const states = (rows: ReturnType<typeof build>) => rows.map((row) => `${kindOf(row)}:${portOf(row) ?? ''}:${failed(row) ? 'failed' : 'passed'}`);

  it('sends a failed check on the asset, under the tls-pqc sub-source, with its name, its code, its port, the layer it checks and a link to the inject that ran it', () => {
    const messages = build([finding('example.com:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-a'], 'finding-7')]);
    expect(messages).toEqual([{
      version: '1.0',
      id: 'asset-a:tls-pqc:no_tls13:443',
      observedAt: new Date('2026-12-01T10:00:00Z'),
      asset: { assetId: 'sa-a' },
      subSource: 'tls-pqc',
      status: 'open',
      scope: 'tls-pqc:asset-a:443',
      metadata: [{ label: 'Port', value: 443, type: 'number' }],
      provenance: { link: LINK },
      evidence: 'example.com:443: TLS 1.3 not supported',
      kind: 'compliance_check',
      subject: { code: 'tls13_supported', name: 'TLS 1.3 supported' },
      result: 'fail',
      compliance: { controls: [{ control: 'DIT-PQC', reach: 0.8 }] },
      effects: {
        degrades: [{ control: 'DIT-PQC', function: 'renders_unusable', technique: 'T1040' }, { control: 'DIT-PQC', function: 'renders_unusable', technique: 'T1557' }],
      },
    }]);
    expect(parsed(messages[0])).toHaveProperty('message');
  });

  it('keys a check on its asset, kind and port, never on an OpenAEV id', () => {
    const [first] = build([finding('example.com:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-a'], 'finding-1')]);
    const [second] = build([finding('example.com:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-a'], 'finding-2')]);

    expect(second.id).toBe(first.id);
  });

  it('writes one row per kind and port', () => {
    const rows = build([
      finding('example.com:443: legacy protocol TLSv1 accepted [legacy protocol]', ['asset-a'], 'f-1'),
      finding('example.com:443: legacy protocol TLSv1.1 accepted [legacy protocol]', ['asset-a'], 'f-2'),
      finding('example.com:8443: legacy protocol TLSv1 accepted [legacy protocol]', ['asset-a'], 'f-3'),
    ]);

    expect(rows.map((row) => [kindOf(row), portOf(row)])).toEqual([['legacy_protocol', 443], ['legacy_protocol', 8443]]);
  });

  it('passes every check of a port the report proves tested and that the run reported no defect on, failing the reported ones', () => {
    const rows = build([finding('example.com:443: TLS 1.3 not supported', ['asset-a'], 'n-1')], [endpoint(443)]);

    expect(states(rows)).toEqual([
      'no_tls13:443:failed',
      'no_hybrid_key_exchange:443:passed',
      'legacy_protocol:443:passed',
      'ca_on_p256:443:passed',
      'key_below_transition_floor:443:passed',
      'weak_certificate:443:passed',
    ]);
    expect(rows[1]).toEqual(expect.objectContaining({ provenance: { link: LINK }, scope: 'tls-pqc:asset-a:443', id: 'asset-a:tls-pqc:no_hybrid_key_exchange:443', result: 'pass' }));
  });

  it('words a passed check as its name on its port, which the history line of its finding then reads, as a failed one reads the injector\'s line', () => {
    const rows = build([finding('example.com:443: TLS 1.3 not supported', ['asset-a'], 'n-1')], [endpoint(443)]);

    expect(rows.map((row) => row.evidence).slice(0, 2)).toEqual(['example.com:443: TLS 1.3 not supported', 'Hybrid key exchange on port 443']);
  });

  it('words a check that names no port, on an OpenAEV that exposes no report, with no port and the injector\'s own line', () => {
    const rows = build([{ finding_id: 'e-1', finding_type: 'cve', finding_value: 'TLS-PQC-CLASSICAL-KEY-EXCHANGE', finding_asset: { asset_id: 'asset-a' } }]);

    expect(rows.map((row) => [row.id, row.metadata ?? null, row.evidence])).toEqual([['asset-a:tls-pqc:no_hybrid_key_exchange:', null, 'TLS-PQC-CLASSICAL-KEY-EXCHANGE']]);
  });

  it('passes nothing on a port the run did not reach, nor on another asset port', () => {
    const rows = build([], [endpoint(443, { reachable: false }), endpoint(8443, { openaevAssetId: 'asset-b' })]);

    expect(rows).toEqual([]);
  });

  it('leaves the transition floor of a port whose certificate the run reported weak as it was, the injector not checking it', () => {
    const rows = build([{ finding_id: 'w-1', finding_type: 'weakness', finding_value: 'api.example.com:443: certificate \'CN=api\' is weak: signed with sha1WithRSAEncryption', finding_asset: { asset_id: 'asset-a' } }], [endpoint(443)]);

    expect(states(rows)).toContain('weak_certificate:443:failed');
    expect(states(rows).some((state) => state.startsWith('key_below_transition_floor'))).toBe(false);
  });

  it('places an exposure named without its endpoint on the ports the report shows it on', () => {
    const rows = build([
      { finding_id: 'e-1', finding_type: 'cve', finding_value: 'TLS-PQC-CLASSICAL-KEY-EXCHANGE', finding_asset: { asset_id: 'asset-a' } },
      { finding_id: 'e-2', finding_type: 'cve', finding_value: 'TLS-PQC-LEGACY-PROTOCOL', finding_asset: { asset_id: 'asset-a' } },
    ], [endpoint(443), endpoint(8443, { hybridKeyExchange: false, acceptedVersions: ['TLSv1.1', 'TLSv1.2'] })]);

    expect(states(rows).filter((state) => state.endsWith('failed'))).toEqual(['no_hybrid_key_exchange:8443:failed', 'legacy_protocol:8443:failed']);
    expect(states(rows)).toContain('no_hybrid_key_exchange:443:passed');
  });

  it('passes no check of a port the run reports a failed handshake or no check on, whatever its report says', () => {
    const rows = build([
      finding('example.com:8443: TLS handshake failed (no answer)', ['asset-a']),
      finding('example.com:9443: not checked (scan time limit reached)', ['asset-a']),
    ], [endpoint(443), endpoint(8443), endpoint(9443)]);

    expect(new Set(rows.map((row) => portOf(row)))).toEqual(new Set([443]));
  });

  it.each(['TLSv1', 'TLSv1.0', 'TLSv1.1', 'SSLv3', 'SSLv2'])('places a legacy protocol exposure on a port that accepts %s', (version) => {
    const rows = build([{ finding_id: 'e-1', finding_type: 'cve', finding_value: 'TLS-PQC-LEGACY-PROTOCOL', finding_asset: { asset_id: 'asset-a' } }], [
      endpoint(443),
      endpoint(8443, { acceptedVersions: [version, 'TLSv1.2'] }),
    ]);

    expect(states(rows).filter((state) => state.startsWith('legacy_protocol'))).toEqual(['legacy_protocol:8443:failed', 'legacy_protocol:443:passed']);
  });

  it('places no legacy protocol exposure on a port accepting TLS 1.2 and 1.3 only, keeping it with no port', () => {
    const rows = build([{ finding_id: 'e-1', finding_type: 'cve', finding_value: 'TLS-PQC-LEGACY-PROTOCOL', finding_asset: { asset_id: 'asset-a' } }], [
      endpoint(443, { acceptedVersions: ['TLSv1.2', 'TLSv1.3'] }),
    ]);

    expect(states(rows).filter((state) => state.startsWith('legacy_protocol'))).toEqual(['legacy_protocol::failed', 'legacy_protocol:443:passed']);
  });

  it('keeps an exposure with no port when the run exposes no report, and passes nothing then', () => {
    const rows = build([{ finding_id: 'e-1', finding_type: 'cve', finding_value: 'TLS-PQC-CLASSICAL-KEY-EXCHANGE', finding_assets: [{ asset_id: 'asset-a' }] }]);

    expect(states(rows)).toEqual(['no_hybrid_key_exchange::failed']);
    expect(rows[0].scope).toBe('tls-pqc:asset-a');
  });

  it('writes the weakness, the notes and the exposures of the current injector', () => {
    const rows = build([
      { finding_id: 'w-1', finding_type: 'weakness', finding_value: 'api.example.com:443: certificate \'CN=api\' is weak: signed with sha1WithRSAEncryption', finding_assets: [{ asset_id: 'asset-a' }] },
      { finding_id: 'n-1', finding_type: 'text', finding_value: 'api.example.com:443: certificate \'CN=api\' key RSA 2048 bits is below the RSA 3072 transition floor', finding_assets: [{ asset_id: 'asset-a' }] },
      { finding_id: 'e-1', finding_type: 'cve', finding_value: 'TLS-PQC-LEGACY-PROTOCOL', finding_assets: [{ asset_id: 'asset-a' }] },
    ]);

    expect(rows.map((row) => [kindOf(row), portOf(row)])).toEqual([
      ['weak_certificate', 443],
      ['key_below_transition_floor', 443],
      ['legacy_protocol', null],
    ]);
    expect(rows[0].evidence).toBe('api.example.com:443: certificate \'CN=api\' is weak: signed with sha1WithRSAEncryption');
  });

  it('writes no check from a failed handshake or a port not checked, which say the run did not see the port', () => {
    expect(build([
      finding('example.com:443: TLS handshake failed (no answer) [handshake failed]', ['asset-a']),
      finding('example.com:8443: not checked (scan time limit reached)', ['asset-a']),
    ], [endpoint(443, { reachable: false })])).toEqual([]);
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

    expect(rows.map((row) => [kindOf(row), portOf(row)])).toEqual([
      ['no_tls13', 443],
      ['unrecognised_line', null],
    ]);
    expect(rows[1].id).toBe('asset-a:tls-pqc:unrecognised_line:');
    expect(rows[1].evidence).toBe('CVE-2024-1234 [open]\nexample.com:443: hybrid key agreement missing');
  });

  it('passes no check of an asset the run reported a line on that this reader does not recognise', () => {
    const rows = build([finding('example.com:443: hybrid key agreement missing', ['asset-a'], 'u-1')], [endpoint(443)]);

    expect(states(rows)).toEqual(['unrecognised_line::failed']);
  });

  it('words the unrecognised row the same whatever order the run lists its lines in', () => {
    const findings = [
      finding('example.com:443: hybrid key agreement missing', ['asset-a'], 'u-2'),
      finding('CVE-2024-1234 [open]', ['asset-a'], 'u-9'),
    ];

    expect(build(findings.toReversed())).toEqual(build(findings));
  });

  it('links every row of a run to the inject page, without its findings tab, and to nothing when OpenAEV has no browser URL', () => {
    const rows = build([finding('example.com:443: TLS 1.3 not supported', ['asset-a'])], [endpoint(443)]);
    expect(new Set(rows.map((row) => row.provenance?.link))).toEqual(new Set([LINK]));

    const unlinked = buildTlsPqcMessages({
      run: run({ injectId: 'inject-9', simulationId: 'simulation-9' }),
      linkTo: openaevLinker(null, 'tenant-1'),
      openaevAssetId: 'asset-a',
      supportingAssetId: 'sa-a',
    });
    expect(unlinked.every((row) => row.provenance?.link === null)).toBe(true);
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
