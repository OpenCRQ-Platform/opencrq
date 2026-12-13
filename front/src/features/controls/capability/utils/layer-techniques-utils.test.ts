import { describe, expect, it } from 'vitest';
import { tacticsByTechnique } from './layer-techniques-utils';

const TAXONOMY = {
  tactics: [
    { id: 'exfiltration', name: 'Exfiltration', order: 12 },
    { id: 'credential-access', name: 'Credential Access', order: 6 },
    { id: 'discovery', name: 'Discovery', order: 7 },
  ],
  techniques: [
    { id: 't1040', parentTechniqueId: null },
    { id: 't1020', parentTechniqueId: null },
    { id: 't1020.001', parentTechniqueId: 't1020' },
    { id: 't1557.002', parentTechniqueId: 't1557' },
  ],
  junctions: [
    { tacticId: 'discovery', techniqueId: 't1040' },
    { tacticId: 'credential-access', techniqueId: 't1040' },
    { tacticId: 'exfiltration', techniqueId: 't1020' },
  ],
};

describe('tacticsByTechnique', () => {
  it('should list a technique under each of its tactics, in the matrix order', () => {
    expect(tacticsByTechnique(TAXONOMY, ['t1040']).get('t1040')?.map((tactic) => tactic.name)).toEqual(['Credential Access', 'Discovery']);
  });

  it('should read a sub-technique filed under no tactic of its own on its parent', () => {
    expect(tacticsByTechnique(TAXONOMY, ['t1020.001']).get('t1020.001')).toEqual([{ id: 'exfiltration', name: 'Exfiltration' }]);
  });

  it('should leave a technique no tactic carries, nor its parent, with none', () => {
    expect(tacticsByTechnique(TAXONOMY, ['t1557.002']).get('t1557.002')).toEqual([]);
  });
});
