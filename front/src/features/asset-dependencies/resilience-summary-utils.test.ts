import type { PrimaryToPrimaryLinkStrength, SecurityNeedLevel } from '@app/module/client';
import { describe, expect, it } from 'vitest';
import type { GraphRequirement, PrimaryGraphAsset, PrimaryGraphLink } from './primary-asset-graph-utils';
import { buildPrimaryAssetGraph } from './primary-asset-graph-utils';
import { ANY_RESOURCE_TYPE } from './primary-to-primary-links-utils';
import { resilienceSummary } from './resilience-summary-utils';

const asset = (id: string, availability: SecurityNeedLevel): PrimaryGraphAsset => ({
  id, name: id, businessFunction: null, availability, integrity: null, confidentiality: null, traceability: null, businessValueCategories: [],
});

const link = (id: string, dependentAssetId: string, providerAssetId: string, strength: PrimaryToPrimaryLinkStrength): PrimaryGraphLink => ({
  id, dependentAssetId, providerAssetId, strength, dependencyResourceTypeId: null, dependencyResourceTypeName: null,
});

const requirement = (id: string, assetId: string): GraphRequirement => ({
  id,
  name: id,
  interestedParties: [{ id: 'party', name: 'Party' }],
  protectsConfidentiality: false,
  protectsIntegrity: false,
  protectsAvailability: true,
  primaryAssets: [{ id: assetId }],
  businessValueCategories: [],
});

// Cloud hosting carries billing, support and onboarding; billing relies on hosting and hosting, by
// an unknown link, on billing, a loop. Reporting depends on hosting and, weakly, on billing.
const assets = [asset('hosting', 'very_high'), asset('onboarding', 'very_high'), asset('billing', 'very_high'), asset('reporting', 'low')];
const links = [
  link('l1', 'billing', 'hosting', 'critical'),
  link('l2', 'reporting', 'hosting', 'important'),
  link('l3', 'onboarding', 'hosting', 'critical'),
  link('l4', 'reporting', 'billing', 'minor'),
  link('l5', 'hosting', 'billing', 'unknown'),
];
const requirements = [requirement('sla', 'onboarding'), requirement('reports', 'reporting'), requirement('invoices', 'billing')];
const model = buildPrimaryAssetGraph(
  assets,
  links,
  { keptIds: new Set(assets.map((candidate) => candidate.id)), hiddenStrengths: new Set(), resourceType: ANY_RESOURCE_TYPE },
  { requirements, brokenIds: new Set(['sla']), hiddenCriteria: new Set() },
);
const supports = [
  { supportingAssetId: 'database', primaryAssetId: 'billing' },
  { supportingAssetId: 'database', primaryAssetId: 'reporting' },
  { supportingAssetId: 'database', primaryAssetId: 'onboarding' },
  { supportingAssetId: 'vpn', primaryAssetId: 'onboarding' },
  { supportingAssetId: 'vpn', primaryAssetId: 'elsewhere' },
];

const summarize = (brokenIds: ReadonlySet<string> = new Set(['sla'])) => resilienceSummary(assets, links, supports, model, brokenIds, (id) => id);

describe('resilienceSummary', () => {
  it('ranks the very high primary assets by the very high ones their outage stops through strong links', () => {
    expect(summarize().critical).toEqual([
      { assetId: 'hosting', stops: 3, strong: 3, critical: 2 },
      { assetId: 'billing', stops: 3, strong: 0, critical: 0 },
      { assetId: 'onboarding', stops: 0, strong: 0, critical: 0 },
    ]);
  });

  it('keeps as a point of failure an asset stopping two very high primary assets, a loop counted as stopped', () => {
    expect(summarize().primaryPoints).toEqual([{ assetId: 'hosting', stops: 3, strong: 3, critical: 2 }]);
  });

  it('counts the primary assets a supporting asset supports directly as stopped, and ignores those of another scope', () => {
    const { supportingPoints, supportingAssetCount } = summarize();

    // Billing's link back to hosting is unknown, so hosting stops but not strongly; the VPN carries one very high asset alone.
    expect(supportingPoints).toEqual([{ assetId: 'database', stops: 4, strong: 3, critical: 2 }]);
    expect(supportingAssetCount).toBe(2);
  });

  it('lists the requirements at stake through a very high asset, leaving out those a scenario already breaks', () => {
    expect(summarize().atStake).toEqual([
      { requirementId: 'invoices', throughAssetId: 'billing', distance: 0 },
      { requirementId: 'reports', throughAssetId: 'hosting', distance: 1 },
    ]);
    expect(summarize(new Set()).atStake.map((entry) => [entry.requirementId, entry.throughAssetId, entry.distance])).toEqual([
      ['invoices', 'billing', 0],
      ['sla', 'onboarding', 0],
      ['reports', 'hosting', 1],
    ]);
  });

  it('counts each loop on the outage of each asset it brings back, and names the link closing them', () => {
    const { loopCount, loopedAssetCount, closing } = summarize();

    expect(loopCount).toBe(2);
    expect(loopedAssetCount).toBe(2);
    expect(closing).toEqual([{ dependentId: 'hosting', providerId: 'billing', strength: 'unknown', count: 2 }]);
  });

  it('finds nothing in a scope without links', () => {
    const empty = resilienceSummary(assets, [], [], buildPrimaryAssetGraph(assets, [], {
      keptIds: new Set(), hiddenStrengths: new Set(), resourceType: ANY_RESOURCE_TYPE,
    }), new Set(), (id) => id);

    expect(empty.primaryPoints).toEqual([]);
    expect(empty.supportingPoints).toEqual([]);
    expect(empty.loopCount).toBe(0);
    expect(empty.closing).toEqual([]);
    expect(empty.critical.map((outage) => outage.stops)).toEqual([0, 0, 0]);
  });
});
