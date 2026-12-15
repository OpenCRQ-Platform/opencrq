import { describe, expect, it } from 'vitest';
import { observationScope } from './observation-reading';

describe('observationScope', () => {
  const observation = { origin: 'connector' as const, scope: '', createdByName: null, scopeAssetName: null, scenarioName: null };

  it('names the person who added the finding by hand', () => {
    expect(observationScope({ ...observation, origin: 'manual', createdByName: 'Alex Martin' })).toBe('Alex Martin');
  });

  it('prefers the asset as the source names it', () => {
    expect(observationScope({ ...observation, scope: 'tls-pqc:oaev-1:443', scopeAssetName: 'cust-api-gw' })).toBe('cust-api-gw');
    expect(observationScope({ ...observation, scopeAssetName: 'CUST-API-01' })).toBe('CUST-API-01');
  });

  it('names the scenario its own message named, whichever scenario the finding holds', () => {
    expect(observationScope({ ...observation, scope: 'scn-1', scenarioName: 'Ransomware PME' })).toBe('Ransomware PME');
    expect(observationScope({ ...observation, scope: 'scn-2', scenarioName: 'Credential theft' })).toBe('Credential theft');
  });

  it('keeps the scenario id when its message named no name', () => {
    expect(observationScope({ ...observation, scope: 'scn-1' })).toBe('scn-1');
  });

  it('keeps a tls-pqc scope to its asset when no name is known, the port being read apart', () => {
    expect(observationScope({ ...observation, scope: 'tls-pqc:oaev-1:443' })).toBe('oaev-1');
  });

  it('keeps the stored scope otherwise, and nothing for an empty one', () => {
    expect(observationScope({ ...observation, origin: 'xtm_one', scope: 'github' })).toBe('github');
    expect(observationScope(observation)).toBeNull();
  });
});
