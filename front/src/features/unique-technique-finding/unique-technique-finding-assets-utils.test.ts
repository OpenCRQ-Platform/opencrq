import { i18n } from '@lingui/core';
import { beforeAll, describe, expect, it } from 'vitest';
import type { UniqueTechniqueFindingAssetSource } from './unique-technique-finding-assets-utils';
import { toUniqueTechniqueFindingAssetRow } from './unique-technique-finding-assets-utils';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

const source = (overrides: Partial<UniqueTechniqueFindingAssetSource>): UniqueTechniqueFindingAssetSource => ({
  evidenceId: 'e1',
  type: 'attack_simulation',
  cveId: null,
  cveTitle: null,
  mitreTechniqueExternalId: 'T1059',
  mitreTechniqueName: 'Command and Scripting Interpreter',
  expectationType: 'detection',
  misconfigurationCheck: null,
  misconfigurationKind: null,
  misconfigurationCounted: null,
  misconfigurationLine: null,
  attackControl: null,
  attackFunction: null,
  attackTechnique: null,
  attackProcedure: null,
  currentState: 'applicable',
  listState: 'applicable',
  reappearanceCount: 0,
  stateOrigin: null,
  dismissalType: null,
  score: null,
  band: null,
  pendingVector: false,
  nvdRecordMissing: false,
  assetName: 'ws-fin-014',
  assetDerivedName: null,
  assetCategoryId: 'host',
  assetCriticality: 'high',
  assetPlatforms: ['linux', 'windows'],
  sources: ['openaev'],
  lastEvaluatedAt: null,
  staleTest: null,
  firstSeenAt: null,
  ...overrides,
});

describe('toUniqueTechniqueFindingAssetRow', () => {
  it('should keep the finding row and carry the asset criticality, platforms and attack results beside it', () => {
    const row = toUniqueTechniqueFindingAssetRow(source({}), { prevention: 'held', detection: 'got_through' });

    expect(row).toMatchObject({
      id: 'e1',
      name: 'T1059',
      kind: 'attack_simulation',
      assetName: 'ws-fin-014',
      assetCriticality: 'high',
      assetPlatforms: ['linux', 'windows'],
      results: { prevention: 'held', detection: 'got_through' },
    });
  });

  it('should count the age in whole days since the finding was first seen', () => {
    const row = toUniqueTechniqueFindingAssetRow(
      source({ firstSeenAt: new Date('2026-09-17T12:00:00Z') }),
      undefined,
      new Date('2026-10-08T12:00:00Z'),
    );

    expect(row.ageDays).toBe(21);
  });
});
