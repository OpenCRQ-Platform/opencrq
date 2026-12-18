import { getTableColumns } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { compareFindingDefinitionKeys, compareFindingKeys } from './finding-lock-order';
import { ASSET_EVIDENCE_KEY, ASSET_EVIDENCE_UNIQUE, assetEvidence } from './schema';

describe('ASSET_EVIDENCE_KEY', () => {
  it('lists the columns of asset_evidence_uq, in its order, each with its type', () => {
    const bySqlName = new Map(Object.entries(getTableColumns(assetEvidence)).map(([key, column]) => [column.name, { key, column }]));
    const constraint = getTableConfig(assetEvidence).uniqueConstraints.find(({ name }) => name === ASSET_EVIDENCE_UNIQUE);

    expect(constraint?.columns.map(({ name }) => bySqlName.get(name)).map((entry) => ({ column: entry?.key, type: entry?.column.getSQLType() })))
      .toEqual(ASSET_EVIDENCE_KEY);
  });
});

describe('compareFindingKeys', () => {
  const finding = (supportingAssetId: string, definitionId: string) => ({ supportingAssetId, definitionId });

  it('orders on the asset before the definition', () => {
    expect(compareFindingKeys(
      finding('019edb28-0018-7000-8000-9d0a425e6329', '019edb28-0004-7000-8000-000000000001'),
      finding('019edb28-0019-7000-8000-9d0a425e6329', '019edb28-0003-7000-8000-000000000001'),
    )).toBeLessThan(0);
  });

  it('orders a uuid as Postgres does, by its hex digits', () => {
    const asset = '019edb28-0018-7000-8000-9d0a425e6329';
    expect(compareFindingKeys(finding(asset, '019edb28-0004-7000-8000-00000000000a'), finding(asset, '019edb28-0004-7000-8000-000000000009'))).toBeGreaterThan(0);
    expect(compareFindingKeys(finding(asset, '019edb28-0004-7000-8000-000000000009'), finding(asset, '019edb28-0004-7000-8000-000000000009'))).toBe(0);
  });
});

describe('compareFindingDefinitionKeys', () => {
  const definition = (identifier: string, kind = 'misconfiguration') => ({ kind, identifier });

  it('orders on the kind before the identifier', () => {
    expect(compareFindingDefinitionKeys(definition('a', 'misconfiguration'), definition('b', 'attack_simulation'))).toBeGreaterThan(0);
  });

  it('orders an identifier by its UTF-8 bytes, a character past U+FFFF after one below it', () => {
    expect(compareFindingDefinitionKeys(definition('edr-🛡'), definition('edr-ａ'))).toBeGreaterThan(0);
    expect(compareFindingDefinitionKeys(definition('alpha'), definition('alpha'))).toBe(0);
  });
});
