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

/** The row id the former post-quantum control held, which its tenants' declarations point to. */
const FORMER_POST_QUANTUM_ROW = '0b855a55-00f4-5cd3-a34d-301763adaf28';

describe('the post-quantum layers of the catalogue', () => {
  it('generates the catalogue from version 9.2.6, the post-quantum control split into two layers', () => {
    expect(CONTROL_CATALOGUE_PROVENANCE.catalogueVersion).toBe('9.2.6');
    expect(controlCapabilitiesData).toHaveLength(53);
    expect(controlCapabilitiesData.some((cap) => cap.externalId === 'PQC')).toBe(false);
    expect(controlCapabilitiesData.filter((cap) => isLayer(cap)).map((cap) => cap.externalId)).toEqual(['TLS-PQC', 'BKP-PQC']);
  });

  it('keeps the former row on TLS-PQC, a layer of TLS, and makes BKP-PQC a layer of BKP', () => {
    expect(capabilityOf('TLS-PQC')).toMatchObject({ id: FORMER_POST_QUANTUM_ROW, name: 'Post-Quantum Key Exchange', parentId: capabilityOf('TLS').id });
    expect(capabilityOf('BKP-PQC')).toMatchObject({ parentId: capabilityOf('BKP').id });
  });

  it('nests layers one level only', () => {
    const parents = new Set(controlCapabilitiesData.flatMap((cap) => (cap.parentId == null ? [] : [cap.parentId])));
    expect(controlCapabilitiesData.filter((cap) => parents.has(cap.id)).every((cap) => cap.parentId == null)).toBe(true);
  });

  it('names each layer level before a colon in its rung labels', () => {
    expect(rungNamesOf('TLS-PQC')).toEqual([
      'Absent',
      'Hybrid offered, classical fallback accepted',
      'Hybrid offered, classical fallback limited to listed legacy clients',
      'Hybrid enforced',
    ]);
    expect(rungNamesOf('BKP-PQC')).toEqual(['Absent', 'Present on new exports', 'Earlier archives protected too', 'Present and enforced']);
  });

  it('carries the former levels over: L2 reads as L1 on TLS-PQC, L2 and L3 give BKP-PQC L2', () => {
    expect(controlCapabilitySplitsData).toEqual([{
      fromExternalId: 'PQC',
      capabilityId: FORMER_POST_QUANTUM_ROW,
      layers: [
        { capabilityId: FORMER_POST_QUANTUM_ROW, externalId: 'TLS-PQC', rungs: { L0: 'L0', L1: 'L1', L2: 'L1', L3: 'L3' } },
        { capabilityId: capabilityOf('BKP-PQC').id, externalId: 'BKP-PQC', rungs: { L2: 'L2', L3: 'L2' } },
      ],
    }]);
  });
});

describe('the renders-unusable edges of the catalogue', () => {
  it('carries a duration on every renders-unusable edge, and on no other', () => {
    for (const edge of controlCapabilityEdgesData) {
      expect(edge.unusableDuration !== undefined).toBe(edge.function === 'renders_unusable');
    }
  });

  it('reclassifies the traffic encryption of TLS and WIFI on sniffing and interposition with a classical duration', () => {
    expect(unusableEdgesOf('TLS')).toEqual(['T1040:classical', 'T1557.002:classical', 'T1557.003:classical', 'T1557.004:classical', 'T1557:classical']);
    expect(unusableEdgesOf('WIFI')).toEqual(['T1040:classical']);
  });

  it('splits the post-quantum links between traffic and backups, all lasting beyond the quantum horizon', () => {
    const traffic = ['T1020', 'T1020.001', 'T1040', 'T1557', 'T1557.001', 'T1557.002', 'T1557.003', 'T1557.004'];
    const backups = ['T1530', 'T1537', 'T1567', 'T1567.002'];
    expect(unusableEdgesOf('TLS-PQC')).toEqual(traffic.map((technique) => `${technique}:beyond_quantum_horizon`).sort());
    expect(unusableEdgesOf('BKP-PQC')).toEqual(backups.map((technique) => `${technique}:beyond_quantum_horizon`).sort());
    for (const layer of ['TLS-PQC', 'BKP-PQC']) {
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
    const layerIds = new Set([capabilityOf('TLS-PQC').id, capabilityOf('BKP-PQC').id]);
    expect(controlCapabilityEdgesData
      .filter((edge) => layerIds.has(edge.capabilityId))
      .map((edge) => readEdgeFunction(edge.function, edge.unusableDuration))
      .filter((fn) => fn !== null)).toEqual([]);
  });
});
