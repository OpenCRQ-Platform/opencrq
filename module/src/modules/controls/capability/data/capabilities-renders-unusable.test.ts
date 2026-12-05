import { describe, expect, it } from 'vitest';
import { readEdgeFunction } from '../edge-reading';
import { CONTROL_CATALOGUE_PROVENANCE, controlCapabilitiesData, controlCapabilityEdgesData, controlCapabilityStrengthRungLabelsData } from './capabilities.generated';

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

describe('the renders-unusable edges of the catalogue', () => {
  it('generates the catalogue from version 9.2.5, with the post-quantum control among 52', () => {
    expect(CONTROL_CATALOGUE_PROVENANCE.catalogueVersion).toBe('9.2.5');
    expect(controlCapabilitiesData).toHaveLength(52);
    expect(capabilityOf('PQC')).toMatchObject({ name: 'Post-Quantum Cryptography', domain: 'data' });
  });

  it('names the post-quantum strength rungs Absent, Hybrid offered and Hybrid enforced', () => {
    const labels = controlCapabilityStrengthRungLabelsData
      .filter((rung) => rung.capabilityId === capabilityOf('PQC').id)
      .toSorted((a, b) => a.rung.localeCompare(b.rung))
      .map((rung) => rung.label.split(':')[0]);
    expect(labels).toEqual(['Absent', 'Hybrid offered', 'Hybrid offered, and exported backups protected', 'Hybrid enforced']);
  });

  it('carries a duration on every renders-unusable edge, and on no other', () => {
    for (const edge of controlCapabilityEdgesData) {
      expect(edge.unusableDuration !== undefined).toBe(edge.function === 'renders_unusable');
    }
  });

  it('reclassifies the traffic encryption of TLS and WIFI on sniffing and interposition with a classical duration', () => {
    expect(unusableEdgesOf('TLS')).toEqual(['T1040:classical', 'T1557.002:classical', 'T1557.003:classical', 'T1557.004:classical', 'T1557:classical']);
    expect(unusableEdgesOf('WIFI')).toEqual(['T1040:classical']);
  });

  it('gives the post-quantum control renders-unusable edges only, lasting beyond the quantum horizon', () => {
    const pqcEdges = controlCapabilityEdgesData.filter((edge) => edge.capabilityId === capabilityOf('PQC').id);
    expect(pqcEdges.map((edge) => `${edge.function}:${edge.unusableDuration}`)).toEqual(
      pqcEdges.map(() => 'renders_unusable:beyond_quantum_horizon'),
    );
    expect(new Set(pqcEdges.map((edge) => edge.techniqueExternalId))).toEqual(new Set([
      'T1020', 'T1020.001', 'T1040', 'T1530', 'T1537', 'T1557', 'T1557.001', 'T1557.002', 'T1557.003', 'T1557.004', 'T1567', 'T1567.002',
    ]));
  });
});

describe('readEdgeFunction', () => {
  it('reads a classical renders-unusable edge as the block it was recorded as', () => {
    expect(readEdgeFunction('renders_unusable', 'classical')).toBe('prevent');
    expect(readEdgeFunction('prevent', null)).toBe('prevent');
    expect(readEdgeFunction('detect', undefined)).toBe('detect');
  });

  it('reads no post-quantum edge, so the post-quantum control lowers no outcome', () => {
    expect(readEdgeFunction('renders_unusable', 'beyond_quantum_horizon')).toBeNull();
    const pqcId = capabilityOf('PQC').id;
    expect(controlCapabilityEdgesData
      .filter((edge) => edge.capabilityId === pqcId)
      .map((edge) => readEdgeFunction(edge.function, edge.unusableDuration))
      .filter((fn) => fn !== null)).toEqual([]);
  });
});
