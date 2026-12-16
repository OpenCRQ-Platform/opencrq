import { describe, expect, it } from 'vitest';
import { connectionComesFirst, exampleCall, observationsEndpoint, sourceInitial, unappliedOutcomeOf } from './pushed-source-utils';

describe('pushed source utils', () => {
  it('marks a source with no logo by the first letter of its name, in capitals', () => {
    expect(sourceInitial('wiz')).toBe('W');
    expect(sourceInitial(' qualys')).toBe('Q');
  });

  it('leads with the connection only until a message arrived', () => {
    expect(connectionComesFirst('never_received')).toBe(true);
    expect(connectionComesFirst('healthy')).toBe(false);
    expect(connectionComesFirst('failing')).toBe(false);
  });

  it('asks the server for every outcome under All, and for one under its filter', () => {
    expect(unappliedOutcomeOf('all')).toBeNull();
    expect(unappliedOutcomeOf('refused')).toBe('refused');
    expect(unappliedOutcomeOf('asset_unknown')).toBe('asset_unknown');
  });

  it('builds an example posting to the endpoint of this instance, naming an asset each way', () => {
    const endpoint = observationsEndpoint('https://opencrq.example.com');
    expect(endpoint).toBe('https://opencrq.example.com/api/observations');
    expect(exampleCall(endpoint)).toContain(`curl -X POST ${endpoint}`);
    expect(exampleCall(endpoint)).toContain('"assetId"');
    expect(exampleCall(endpoint)).toContain('"sourceAssetId"');
    expect(exampleCall(endpoint)).toContain('"hints"');
    expect(exampleCall(endpoint)).toContain('"kind": "misconfiguration"');
  });
});
