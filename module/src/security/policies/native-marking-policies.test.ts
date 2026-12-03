import { PgDialect } from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import { describe, expect, it } from 'vitest';
import type { EventOrigin, GatekeeperResult } from '../policy';
import { assetEvidence, budgetReviewClosedTolerances, crqIndicatorGroupScores, crqIndicatorRuns, riskScenarios, storedFiles, supportingAssets } from '../../modules';
import { crqIndicatorRunMarkingPolicy, frozenScenarioMarkingPolicy, nativeClearanceReader, nativeMarkingPolicy, riskScenarioMarkingPolicy, storedFileMarkingPolicy, supportingAssetMarkingPolicy } from './native-marking-policies';

const userId = uuidv7();
const tenantId = uuidv7();
const TLP_RED = 'marking-definition--5e57c739-391a-4eb3-b6be-7d15ca92d5ed';

const client: EventOrigin = { type: 'client', userId, tenantId };

const render = (result: GatekeeperResult) => {
  if (!result) {
    throw new Error('expected a predicate, got undefined');
  }
  return new PgDialect().sqlToQuery(result);
};

describe('nativeClearanceReader', () => {
  it('should narrow a person reading for themselves in a tenant', () => {
    expect(nativeClearanceReader(client)).toEqual({ userId, tenantId });
  });

  it.each<EventOrigin>([
    { type: 'auth' },
    { type: 'system' },
    { type: 'platform', userId },
    { type: 'connector', serviceAccountId: uuidv7(), tenantId },
    { type: 'job', tenantId, jobKind: 'crq-simulation', interactive: false },
    { type: 'client', userId, tenantId, job: { jobKind: 'crq-simulation', interactive: true } },
  ])('should not narrow a $type origin, so scores blend every object', (origin) => {
    expect(nativeClearanceReader(origin)).toBeUndefined();
    expect(nativeMarkingPolicy.read?.(origin, supportingAssets)).toBeUndefined();
  });
});

describe('nativeMarkingPolicy.read', () => {
  it.each([['supporting_assets', supportingAssets], ['risk_scenarios', riskScenarios], ['asset_evidence', assetEvidence]] as const)(
    'should keep a %s row only when all its markings are in the reader\'s clearance or the reader is super administrator',
    (table, columns) => {
      const { sql, params } = render(nativeMarkingPolicy.read?.(client, columns));

      expect(sql).toContain(`"${table}"."marking_refs" <@ array(select cleared.stix_id from marking_definitions as cleared`);
      expect(sql).toContain('held.id = cleared.id or (held.definition_type = cleared.definition_type and held."order" >= cleared."order")');
      expect(sql).toContain('member.user_id = $');
      expect(sql).toContain('is_super_admin');
      expect(params).toContain(userId);
      expect(params).toContain(tenantId);
    },
  );

  it('should leave update and delete to the read rule, so nobody changes a row they cannot see', () => {
    expect(nativeMarkingPolicy.update).toBeUndefined();
    expect(nativeMarkingPolicy.delete).toBeUndefined();
  });
});

describe('supportingAssetMarkingPolicy.read', () => {
  it('should keep a finding only when its supporting asset is in the reader\'s clearance or the reader is super administrator', () => {
    const { sql, params } = render(supportingAssetMarkingPolicy.read?.(client, assetEvidence));

    expect(sql).toContain('"asset_evidence"."supporting_asset_id" in (select marked_asset.id from supporting_assets as marked_asset where marked_asset.tenant_id = $');
    expect(sql).toContain('or marked_asset.marking_refs <@ array(select cleared.stix_id');
    expect(sql).toContain('is_super_admin');
    expect(params).toContain(userId);
    expect(params).toContain(tenantId);
  });

  it('should not narrow a job or a connector, so finding scores blend every finding', () => {
    expect(supportingAssetMarkingPolicy.read?.({ type: 'job', tenantId, jobKind: 'finding-score', interactive: false }, assetEvidence)).toBeUndefined();
    expect(supportingAssetMarkingPolicy.read?.({ type: 'connector', serviceAccountId: uuidv7(), tenantId }, assetEvidence)).toBeUndefined();
  });

  it('should leave update and delete to the read rule', () => {
    expect(supportingAssetMarkingPolicy.update).toBeUndefined();
    expect(supportingAssetMarkingPolicy.delete).toBeUndefined();
  });
});

describe('nativeMarkingPolicy.create', () => {
  it('should let anyone create an unmarked row', () => {
    expect(nativeMarkingPolicy.create?.(client, { tenantId, markingRefs: [] })).toBeUndefined();
    expect(nativeMarkingPolicy.create?.(client, { tenantId })).toBeUndefined();
  });

  it('should refuse a marking the creator does not hold', () => {
    const { sql, params } = render(nativeMarkingPolicy.create?.(client, { tenantId, markingRefs: [TLP_RED] }));

    expect(sql).toContain('array[$');
    expect(sql).toContain('::text[] <@ array(select cleared.stix_id');
    expect(params).toContain(TLP_RED);
    expect(params).toContain(userId);
  });

  it('should not narrow a job creating a marked row', () => {
    expect(nativeMarkingPolicy.create?.({ type: 'job', tenantId, jobKind: 'sync', interactive: false }, { tenantId, markingRefs: [TLP_RED] })).toBeUndefined();
  });
});

describe('riskScenarioMarkingPolicy.read', () => {
  it('should keep a run only when its scenario is in the reader\'s clearance or the reader is super administrator', () => {
    const { sql, params } = render(riskScenarioMarkingPolicy.read?.(client, crqIndicatorRuns));

    expect(sql).toContain('from risk_scenarios as marked_scenario where marked_scenario.id = "crq_indicator_runs"."risk_scenario_id"');
    expect(sql).toContain('marked_scenario.marking_refs <@ array(select cleared.stix_id');
    expect(sql).toContain('is_super_admin');
    expect(params).toContain(userId);
    expect(params).toContain(tenantId);
  });

  it('should not narrow a job or a connector, so a figure still blends every scenario', () => {
    expect(riskScenarioMarkingPolicy.read?.({ type: 'job', tenantId, jobKind: 'crq-simulation', interactive: false }, crqIndicatorRuns)).toBeUndefined();
    expect(riskScenarioMarkingPolicy.read?.({ type: 'connector', serviceAccountId: uuidv7(), tenantId }, crqIndicatorRuns)).toBeUndefined();
  });

  it('should leave update and delete to the read rule', () => {
    expect(riskScenarioMarkingPolicy.update).toBeUndefined();
    expect(riskScenarioMarkingPolicy.delete).toBeUndefined();
  });
});

describe('crqIndicatorRunMarkingPolicy.read', () => {
  it('should keep a row of a run only when the run\'s scenario is in the reader\'s clearance or the reader is super administrator', () => {
    const { sql, params } = render(crqIndicatorRunMarkingPolicy.read?.(client, crqIndicatorGroupScores));

    expect(sql).toContain('from crq_indicator_runs as marked_run inner join risk_scenarios as marked_scenario on marked_scenario.id = marked_run.risk_scenario_id where marked_run.id = "crq_indicator_group_scores"."run_id"');
    expect(sql).toContain('marked_scenario.marking_refs <@ array(select cleared.stix_id');
    expect(sql).toContain('is_super_admin');
    expect(params).toContain(userId);
    expect(params).toContain(tenantId);
  });

  it('should not narrow a job, so a figure still blends every scenario', () => {
    expect(crqIndicatorRunMarkingPolicy.read?.({ type: 'job', tenantId, jobKind: 'crq-simulation', interactive: false }, crqIndicatorGroupScores)).toBeUndefined();
  });

  it('should leave update and delete to the read rule', () => {
    expect(crqIndicatorRunMarkingPolicy.update).toBeUndefined();
    expect(crqIndicatorRunMarkingPolicy.delete).toBeUndefined();
  });
});

describe('storedFileMarkingPolicy', () => {
  it('should keep a file only when all the recorded markings the tenant defines are in the reader\'s clearance or the reader is super administrator', () => {
    const { sql, params } = render(storedFileMarkingPolicy.read?.(client, storedFiles));

    expect(sql).toContain('unnest(coalesce("stored_files"."marking_refs"');
    expect(sql).toContain('marking_definitions as defined_marking');
    expect(sql).toContain('<@ array(select cleared.stix_id');
    expect(sql).toContain('is_super_admin');
    expect(params).toContain(userId);
    expect(params).toContain(tenantId);
  });

  it('should not narrow a job, so an analysis reads the file whoever uploaded it', () => {
    expect(storedFileMarkingPolicy.read?.({ type: 'job', tenantId, jobKind: 'threat-bundle-analysis', interactive: false }, storedFiles)).toBeUndefined();
  });

  it('should leave update and delete to the read rule, so nobody changes a file they cannot read', () => {
    expect(storedFileMarkingPolicy.update).toBeUndefined();
    expect(storedFileMarkingPolicy.delete).toBeUndefined();
  });
});

describe('frozenScenarioMarkingPolicy', () => {
  it('should follow the live scenario while it exists and the tenant-defined frozen markings once it is gone', () => {
    const { sql, params } = render(frozenScenarioMarkingPolicy.read?.(client, budgetReviewClosedTolerances));

    expect(sql).toContain('case when "budget_review_closed_tolerances"."risk_scenario_id" is null then');
    expect(sql).toContain('unnest(coalesce("budget_review_closed_tolerances"."scenario_marking_refs"');
    expect(sql).toContain('marking_definitions as defined_marking');
    expect(sql).toContain('else exists(select 1 from risk_scenarios as marked_scenario where marked_scenario.id = "budget_review_closed_tolerances"."risk_scenario_id"');
    expect(sql).toContain('is_super_admin');
    expect(params).toContain(userId);
    expect(params).toContain(tenantId);
  });

  it('should not narrow a job or a connector', () => {
    expect(frozenScenarioMarkingPolicy.read?.({ type: 'job', tenantId, jobKind: 'probe', interactive: false }, budgetReviewClosedTolerances)).toBeUndefined();
  });
});
