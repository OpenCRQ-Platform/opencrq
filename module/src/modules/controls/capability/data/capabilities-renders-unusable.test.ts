import { describe, expect, it } from 'vitest';
import { readEdgeFunction } from '../edge-reading';
import { isLayer } from '../layers';
import {
  CONTROL_CATALOGUE_PROVENANCE,
  controlCapabilitiesData,
  controlCapabilityEdgesData,
  controlCapabilitySplitsData,
  controlCapabilityStrengthRungLabelsData,
} from './capabilities.generated';

const capabilityOf = (externalId: string) => {
  const capability = controlCapabilitiesData.find((cap) => cap.externalId === externalId);
  if (!capability) {
    throw new Error(`capability ${externalId} missing from the catalogue`);
  }
  return capability;
};

const unusableEdgesOf = (externalId: string): Array<string> => controlCapabilityEdgesData
  .filter((edge) => edge.capabilityId === capabilityOf(externalId).id && edge.function === 'renders_unusable')
  .map((edge) => `${edge.techniqueExternalId}:${edge.unusableDuration}`)
  .sort();

const rungNamesOf = (externalId: string): Array<string | undefined> => controlCapabilityStrengthRungLabelsData
  .filter((rung) => rung.capabilityId === capabilityOf(externalId).id)
  .toSorted((a, b) => a.rung.localeCompare(b.rung))
  .map((rung) => rung.label.split(':')[0]);

/** The rows the encryption controls and their layers held before their renaming, which tenant data points to. */
const ROWS = {
  'DIT': 'efa2cc03-c241-5be0-ba6a-cd5ed0901c5a',
  'DIT-PQC': '0b855a55-00f4-5cd3-a34d-301763adaf28',
  'DAR': 'e5cb2cc4-9c83-56fc-9182-3f47ec395d10',
  'DAR-PQC': 'e5105f09-9e74-540a-a6c5-a63e8de1c438',
} as const;

describe('the encryption controls and their post-quantum layers', () => {
  it('generates the catalogue from version 9.2.7, encryption in transit and at rest each with its layer', () => {
    expect(CONTROL_CATALOGUE_PROVENANCE.catalogueVersion).toBe('9.2.7');
    expect(controlCapabilitiesData).toHaveLength(53);
    expect(controlCapabilitiesData.filter((cap) => ['PQC', 'TLS', 'TLS-PQC', 'KMS', 'BKP-PQC'].includes(cap.externalId))).toEqual([]);
    expect(controlCapabilitiesData.filter((cap) => isLayer(cap)).map((cap) => cap.externalId)).toEqual(['DIT-PQC', 'DAR-PQC']);
  });

  it('keeps every row id, and makes DIT-PQC a layer of DIT and DAR-PQC a layer of DAR', () => {
    for (const [externalId, id] of Object.entries(ROWS)) {
      expect(capabilityOf(externalId).id).toBe(id);
    }
    expect(capabilityOf('DIT')).toMatchObject({ name: 'Data in Transit Encryption' });
    expect(capabilityOf('DAR')).toMatchObject({ name: 'Data at Rest Encryption and Key Management' });
    expect(capabilityOf('DIT-PQC')).toMatchObject({ name: 'Post-Quantum Key Exchange', parentId: ROWS.DIT });
    expect(capabilityOf('DAR-PQC')).toMatchObject({ name: 'Post-Quantum Key Protection', parentId: ROWS.DAR });
    expect(controlCapabilitiesData.filter((cap) => cap.parentId === capabilityOf('BKP').id)).toEqual([]);
  });

  it('nests layers one level only', () => {
    const parents = new Set(controlCapabilitiesData.flatMap((cap) => (cap.parentId == null ? [] : [cap.parentId])));
    expect(controlCapabilitiesData.filter((cap) => parents.has(cap.id)).every((cap) => cap.parentId == null)).toBe(true);
  });

  it('names each layer level before a colon in its rung labels', () => {
    expect(rungNamesOf('DIT-PQC')).toEqual([
      'Absent',
      'Hybrid offered, classical fallback accepted',
      'Hybrid offered, classical fallback limited to listed legacy clients',
      'Hybrid enforced',
    ]);
    expect(rungNamesOf('DAR-PQC')).toEqual(['Absent', 'Present on new keys and new exports', 'Existing data and archives re-protected too', 'Present and enforced']);
  });

  it('splits no control, so no declaration needs its rungs mapped', () => {
    expect(controlCapabilitySplitsData).toEqual([]);
  });
});

describe('the renders-unusable edges of the catalogue', () => {
  it('carries a duration on every renders-unusable edge, and on no other', () => {
    for (const edge of controlCapabilityEdgesData) {
      expect(edge.unusableDuration !== undefined).toBe(edge.function === 'renders_unusable');
    }
  });

  it('reclassifies the traffic encryption of DIT and WIFI on sniffing and interposition with a classical duration', () => {
    expect(unusableEdgesOf('DIT')).toEqual(['T1040:classical', 'T1557.002:classical', 'T1557.003:classical', 'T1557.004:classical', 'T1557:classical']);
    expect(unusableEdgesOf('WIFI')).toEqual(['T1040:classical']);
  });

  it('renders a stored copy taken without its key unusable on DAR, and keeps its blocks on the live system', () => {
    expect(unusableEdgesOf('DAR')).toEqual(['T1530:classical', 'T1537:classical', 'T1578.001:classical', 'T1578:classical']);
    const blocks = controlCapabilityEdgesData
      .filter((edge) => edge.capabilityId === ROWS.DAR && edge.function === 'prevent')
      .map((edge) => edge.techniqueExternalId);
    expect(blocks).toEqual(expect.arrayContaining(['T1003.003', 'T1005', 'T1006', 'T1213.006', 'T1552.004', 'T1565.001', 'T1578.004']));
    expect(blocks).not.toContain('T1530');
  });

  it('gives each post-quantum layer its links, all lasting beyond the quantum horizon', () => {
    const traffic = ['T1020', 'T1020.001', 'T1040', 'T1557', 'T1557.001', 'T1557.002', 'T1557.003', 'T1557.004'];
    const stored = ['T1530', 'T1537', 'T1567', 'T1567.002', 'T1578', 'T1578.001'];
    expect(unusableEdgesOf('DIT-PQC')).toEqual(traffic.map((technique) => `${technique}:beyond_quantum_horizon`).sort());
    expect(unusableEdgesOf('DAR-PQC')).toEqual(stored.map((technique) => `${technique}:beyond_quantum_horizon`).sort());
    for (const layer of ['DIT-PQC', 'DAR-PQC']) {
      expect(controlCapabilityEdgesData.filter((edge) => edge.capabilityId === capabilityOf(layer).id).every((edge) => edge.function === 'renders_unusable')).toBe(true);
    }
  });
});

describe('readEdgeFunction', () => {
  it('reads a classical renders-unusable edge as the block it was recorded as', () => {
    expect(readEdgeFunction('renders_unusable', 'classical')).toBe('prevent');
    expect(readEdgeFunction('prevent', null)).toBe('prevent');
    expect(readEdgeFunction('detect', undefined)).toBe('detect');
  });

  it('reads no post-quantum edge, so the post-quantum layers lower no other outcome', () => {
    expect(readEdgeFunction('renders_unusable', 'beyond_quantum_horizon')).toBeNull();
    const layerIds = new Set<string>([ROWS['DIT-PQC'], ROWS['DAR-PQC']]);
    expect(controlCapabilityEdgesData
      .filter((edge) => layerIds.has(edge.capabilityId))
      .map((edge) => readEdgeFunction(edge.function, edge.unusableDuration))
      .filter((fn) => fn !== null)).toEqual([]);
  });
});
