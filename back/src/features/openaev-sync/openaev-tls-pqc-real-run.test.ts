import { describe, expect, it } from 'vitest';
import type { OpenaevInjectFinding, OpenaevInjectStatus, TlsPqcInjectRun } from './openaev-tls-pqc';
import { buildTlsPqcMessages, openaevInjectFindingSchema, openaevInjectStatusSchema, tlsPqcEndpointsOf, toTlsPqcInjectRun } from './openaev-tls-pqc';

// A finished atomic testing of the tls-pqc injector on OpenAEV 3.261210.0 against three public hosts,
// as `GET /injects/status-all-traces` and `POST /findings/injects/{id}/search` served it, trimmed to
// the fields the reader reads.
const STATUS: OpenaevInjectStatus = openaevInjectStatusSchema.parse({
  status_main_traces: [
    {
      execution_time: '2026-12-10T21:50:00.324448Z',
      execution_status: 'INFO',
    },
    {
      execution_time: '2026-12-10T21:50:03.292104Z',
      execution_status: 'INFO',
    },
    {
      execution_time: '2026-12-10T21:50:13.270173Z',
      execution_status: 'WARNING',
    },
    {
      execution_time: '2026-12-10T21:50:13.273818Z',
      execution_status: 'WARNING',
    },
    {
      execution_time: '2026-12-10T21:50:13.276959Z',
      execution_status: 'EXECUTED',
    },
    {
      execution_time: '2026-12-10T21:50:13.379546Z',
      execution_status: 'EXECUTED',
      execution_structured_output: {
        action_output: '{"endpoints":[{"asset_id":"26cb5f7a-477f-4164-bf8a-99bf677d9fb3","host":"www.google.com","port":443,"reachable":true,"hybrid_pqc":true,"negotiated_group":"X25519MLKEM768","accepted_versions":["TLSv1.0","TLSv1.1","TLSv1.2","TLSv1.3"]},{"asset_id":"12f45239-5c0c-48bb-bf5a-6dd88f72bf75","host":"honey.scanme.sh","port":443,"reachable":true,"hybrid_pqc":false,"negotiated_group":null,"accepted_versions":["TLSv1.0","TLSv1.1","TLSv1.2","TLSv1.3"]},{"asset_id":"ddb9b060-4eec-4d8a-9770-4cbeaaa01731","host":"www.wikipedia.org","port":443,"reachable":true,"hybrid_pqc":true,"negotiated_group":"X25519MLKEM768","accepted_versions":["TLSv1.2","TLSv1.3"]}]}',
      },
    },
    {
      execution_time: '2026-12-10T21:50:13.425601Z',
      execution_status: 'EXECUTED',
      execution_structured_output: {
        expectation_signatures: [],
      },
    },
  ],
});

const FINDINGS: Array<OpenaevInjectFinding> = openaevInjectFindingSchema.array().parse([
  {
    finding_id: 'c1572d70-0e11-432e-b80f-865a4f60dc8a',
    finding_type: 'text',
    finding_value: 'www.google.com:443: CA certificate \'WE2\' uses an ECDSA P-256 key, distrusted by Chrome from 15 March 2027',
    finding_asset: {
      asset_id: '26cb5f7a-477f-4164-bf8a-99bf677d9fb3',
    },
  },
  {
    finding_id: '9ccd5c9e-a8b0-45b9-a524-7a1af1f322df',
    finding_type: 'cve',
    finding_value: 'TLS-PQC-LEGACY-PROTOCOL',
    finding_asset: {
      asset_id: '26cb5f7a-477f-4164-bf8a-99bf677d9fb3',
    },
  },
  {
    finding_id: 'ac6cee89-0612-469f-b3f5-6217625b0a11',
    finding_type: 'weakness',
    finding_value: 'honey.scanme.sh:443: certificate \'honey.scanme.sh\' is weak: expired on 2024-07-08T16:14:21Z',
    finding_asset: {
      asset_id: '12f45239-5c0c-48bb-bf5a-6dd88f72bf75',
    },
  },
  {
    finding_id: '2769d20e-ecd3-4257-ae96-7ed8a994bc78',
    finding_type: 'cve',
    finding_value: 'TLS-PQC-CLASSICAL-KEY-EXCHANGE',
    finding_asset: {
      asset_id: '12f45239-5c0c-48bb-bf5a-6dd88f72bf75',
    },
  },
  {
    finding_id: '45562b1a-74f8-4ae6-af76-a2d38ecbf5af',
    finding_type: 'text',
    finding_value: 'www.wikipedia.org:443: certificate \'*.wikipedia.org\' key EC 256 bits is below the P-384 transition floor',
    finding_asset: {
      asset_id: 'ddb9b060-4eec-4d8a-9770-4cbeaaa01731',
    },
  },
  {
    finding_id: '14f6009f-70fc-4abc-b65a-96fdafdaab08',
    finding_type: 'text',
    finding_value: 'www.google.com:443: certificate \'WE2\' key EC 256 bits is below the P-384 transition floor',
    finding_asset: {
      asset_id: '26cb5f7a-477f-4164-bf8a-99bf677d9fb3',
    },
  },
  {
    finding_id: '40dd63cc-78c8-48b3-bf1f-f8c408df9497',
    finding_type: 'cve',
    finding_value: 'TLS-PQC-LEGACY-PROTOCOL',
    finding_asset: {
      asset_id: '12f45239-5c0c-48bb-bf5a-6dd88f72bf75',
    },
  },
  {
    finding_id: '737ef04f-03c2-4171-895e-4faeadcdc997',
    finding_type: 'weakness',
    finding_value: 'honey.scanme.sh:443: certificate \'R3\' is weak: expired on 2025-09-15T16:00:00Z',
    finding_asset: {
      asset_id: '12f45239-5c0c-48bb-bf5a-6dd88f72bf75',
    },
  },
  {
    finding_id: '3ca930e3-69dd-41dd-8e57-f3b399995241',
    finding_type: 'text',
    finding_value: 'www.google.com:443: certificate \'www.google.com\' key EC 256 bits is below the P-384 transition floor',
    finding_asset: {
      asset_id: '26cb5f7a-477f-4164-bf8a-99bf677d9fb3',
    },
  },
]);

const GOOGLE = '26cb5f7a-477f-4164-bf8a-99bf677d9fb3';
const SCANME = '12f45239-5c0c-48bb-bf5a-6dd88f72bf75';
const WIKIPEDIA = 'ddb9b060-4eec-4d8a-9770-4cbeaaa01731';

const readRun = (): TlsPqcInjectRun => {
  const read = toTlsPqcInjectRun({
    inject_id: '14bdd65b-9c7c-449b-9f1a-bb7fa0e00f53',
    inject_exercise: null,
    inject_injector_contract: { injector_contract_injector_type: 'openaev_tls_pqc' },
    inject_status: { status_name: 'EXECUTED', tracking_end_date: '2026-12-10T21:50:13Z' },
    inject_assets: [SCANME, GOOGLE, WIKIPEDIA],
    inject_asset_groups: [],
  }, FINDINGS, tlsPqcEndpointsOf(STATUS));
  if (read === null) {
    throw new Error('the run did not read');
  }
  return read;
};
const run = readRun();

const checksOf = (openaevAssetId: string) => buildTlsPqcMessages({ run, linkTo: () => null, openaevAssetId, supportingAssetId: `sa-${openaevAssetId}` })
  .map((message) => `${message.id.split(':')[2]}:${message.metadata?.find((entry) => entry.label === 'Port')?.value ?? ''} ${message.result === 'pass' ? 'passed' : 'failed'}`)
  .sort();

describe('a tls-pqc run as a recent OpenAEV serves it', () => {
  it('reads the three endpoints the run checked on port 443 from the one trace carrying the report', () => {
    expect(tlsPqcEndpointsOf(STATUS)?.map(({ openaevAssetId, port, reachable, hybridKeyExchange }) => ({ openaevAssetId, port, reachable, hybridKeyExchange }))).toEqual([
      { openaevAssetId: GOOGLE, port: 443, reachable: true, hybridKeyExchange: true },
      { openaevAssetId: SCANME, port: 443, reachable: true, hybridKeyExchange: false },
      { openaevAssetId: WIKIPEDIA, port: 443, reachable: true, hybridKeyExchange: true },
    ]);
  });

  it('passes every check of the post-quantum ready endpoint but the transition floor its note reports', () => {
    expect(checksOf(WIKIPEDIA)).toEqual([
      'ca_on_p256:443 passed',
      'key_below_transition_floor:443 failed',
      'legacy_protocol:443 passed',
      'no_hybrid_key_exchange:443 passed',
      'no_tls13:443 passed',
      'weak_certificate:443 passed',
    ]);
  });

  it('places the legacy protocol exposure on its port, beside the certificate checks a hybrid endpoint fails', () => {
    expect(checksOf(GOOGLE)).toEqual([
      'ca_on_p256:443 failed',
      'key_below_transition_floor:443 failed',
      'legacy_protocol:443 failed',
      'no_hybrid_key_exchange:443 passed',
      'no_tls13:443 passed',
      'weak_certificate:443 passed',
    ]);
  });

  it('fails the key exchange of an endpoint with none hybrid, and leaves its transition floor alone behind a weak certificate', () => {
    expect(checksOf(SCANME)).toEqual([
      'ca_on_p256:443 passed',
      'legacy_protocol:443 failed',
      'no_hybrid_key_exchange:443 failed',
      'no_tls13:443 passed',
      'weak_certificate:443 failed',
    ]);
  });
});
