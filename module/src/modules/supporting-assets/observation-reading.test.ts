import { describe, expect, it } from 'vitest';
import { observationScope, observationSubSource } from './observation-reading';

describe('observationSubSource', () => {
  it('names the tool the source stored behind it, and nothing when it stored none', () => {
    expect(observationSubSource({ pushedSource: 'github' })).toBe('github');
    expect(observationSubSource({ pushedSource: 'tls-pqc' })).toBe('tls-pqc');
    expect(observationSubSource({ pushedSource: null })).toBeNull();
  });
});

describe('observationScope', () => {
  const noScenario = { sourceScenarioId: null, sourceScenarioName: null };
  const observation = { origin: 'connector' as const, scope: '', createdByName: null, scopeAssetName: null };

  it('names the person who added the finding by hand', () => {
    expect(observationScope({ ...observation, origin: 'manual', createdByName: 'Alex Martin' }, noScenario)).toBe('Alex Martin');
  });

  it('prefers the asset as the source names it', () => {
    expect(observationScope({ ...observation, scope: 'tls-pqc:oaev-1:443', scopeAssetName: 'cust-api-gw' }, noScenario)).toBe('cust-api-gw');
    expect(observationScope({ ...observation, scopeAssetName: 'CUST-API-01' }, noScenario)).toBe('CUST-API-01');
  });

  it('names the scenario the finding was observed under', () => {
    expect(observationScope({ ...observation, scope: 'scn-1' }, { sourceScenarioId: 'scn-1', sourceScenarioName: 'Ransomware PME' })).toBe('Ransomware PME');
  });

  it('keeps a tls-pqc scope to its asset when no name is known, the port being read apart', () => {
    expect(observationScope({ ...observation, scope: 'tls-pqc:oaev-1:443' }, noScenario)).toBe('oaev-1');
  });

  it('keeps the stored scope otherwise, and nothing for an empty one', () => {
    expect(observationScope({ ...observation, origin: 'xtm_one', scope: 'github' }, noScenario)).toBe('github');
    expect(observationScope(observation, noScenario)).toBeNull();
  });
});
