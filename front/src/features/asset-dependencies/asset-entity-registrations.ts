import { plural, t } from '@lingui/core/macro';
import type { LucideIcon } from 'lucide-react';
import {
  AppWindow,
  ArrowUpRight,
  Box,
  Brain,
  Building2,
  Cloud,
  Cpu,
  Crown,
  ExternalLink,
  GitBranch,
  Globe,
  Network,
  Rss,
  Server,
  Shapes,
  Shield,
  ShieldCheck,
  Smartphone,
  User,
} from 'lucide-react';
import type { AssetCriticality, AssetRelationKind, PrimaryToPrimaryLinkStrength, SecurityNeedLevel, SeverityBand } from '@app/module/client';
import { postureBandForScore, postureSeverityBand, resolveSeverityBand, wholePercent } from '@app/module/client';
import type { GraphActionContext } from '../../components/shared/graph-node-actions';
import type { GraphColor, GraphEntityNode, GraphScale, GraphScaleStep } from '../../components/shared/graph-entity-types';
import type { GraphBadgeTone } from '../../components/shared/graph-badges';
import type { CategoryGlyph, DependencyGraphEdge } from './dependency-graph-utils';
import type { PrimaryAssetEntity, SupportingAssetEntity } from './asset-entity-types';
import { registerGraphEntityType } from '../../components/shared/graph-entity-types';
import { registerGraphLinkType } from '../../components/shared/graph-link-types';
import { registerGraphBadgeProvider } from '../../components/shared/graph-badges';
import { registerGraphNodeAction } from '../../components/shared/graph-node-actions';
import { trpcClient } from '../../lib/trpc';
import { getAssetCategoryLabel, getAssetCriticalityLabel } from '../../utils';
import { assetNameText } from '../../utils/asset-name-utils';
import { securityNeedLabel } from '../primary-assets/primary-asset-fields-labels';
import { severityBandLabel } from '../finding-score/ui/severity-ramp';
import { assetRelationKindLabel, assetRelationLegendLabel } from '../supporting-assets/asset-relation-labels';
import { assetDomain, assetDomainColor, categoryGlyph, criticalityRingProperty } from './dependency-graph-utils';
import { ANTENNA_GLYPH, CROWN_GLYPH, GLYPHS, PRIMARY_ASSET_GLYPH, SHIELD_GLYPH } from './dependency-graph-painter';
import { PRIMARY_ASSET_TYPE, SUPPORTING_ASSET_TYPE } from './asset-entity-types';
import { criticalImportantLabel, getLinkStrengthLabel } from './link-strength-labels';
import { getLinkRoleLabel } from './link-role-labels';
import { findingCountLabel, postureScoreLabel } from './components/asset-findings-labels';

export const CATEGORY_ICON: Record<CategoryGlyph, LucideIcon> = {
  'server': Server,
  'box': Box,
  'cloud': Cloud,
  'globe': Globe,
  'network': Network,
  'smartphone': Smartphone,
  'cpu': Cpu,
  'user': User,
  'app-window': AppWindow,
  'brain': Brain,
  'git-branch': GitBranch,
  'shield-check': ShieldCheck,
  'shapes': Shapes,
};

const BRAND: GraphColor = { property: '--fds-color-filigran-brand-primary', fallback: '#0079a8' };
const NEUTRAL: GraphColor = { property: '--fds-color-feedback-neutral-primary', fallback: '#7a7c85' };
const FEEDBACK_FALLBACK: Record<string, string> = { error: '#e51e10', warning: '#e6700f', alert: '#b8870a', success: '#17ab1f', info: '#0079a8' };
const SEVERITY_FAMILY: Record<SeverityBand, string> = { critical: 'error', high: 'warning', medium: 'alert', low: 'success' };

const feedbackColor = (family: string): GraphColor => ({ property: `--fds-color-feedback-${family}-primary`, fallback: FEEDBACK_FALLBACK[family] ?? '#7a7c85' });
const severityColor = (band: SeverityBand): GraphColor => feedbackColor(SEVERITY_FAMILY[band]);
const severityTone = (band: SeverityBand): GraphBadgeTone => (band === 'low' ? 'success' : band === 'critical' ? 'error' : 'warning');

const CRITICALITY_FALLBACK: Record<AssetCriticality, string> = { very_high: '#e51e10', high: '#e6700f', medium: '#b8870a', low: '#17ab1f', unknown: '#7a7c85' };
const criticalityColor = (criticality: AssetCriticality): GraphColor => ({ property: criticalityRingProperty(criticality), fallback: CRITICALITY_FALLBACK[criticality] });

/** Most significant first. */
const NEED_LEVELS = ['very_high', 'high', 'medium', 'low'] as const;
const CRITICALITIES = ['very_high', 'high', 'medium', 'low'] as const;
const STEP_SIZES = [1.45, 1.3, 1.15, 1];

const needLevelOf = (level: SecurityNeedLevel | null): string | null => (level === null || level === 'not_applicable' ? null : level);
export const overallLevelText = (level: SecurityNeedLevel | null): string => (level === null ? t`Not set` : securityNeedLabel(level));

const needLevelSteps = (): Array<GraphScaleStep> => NEED_LEVELS.map((level, index) => ({
  value: level,
  label: securityNeedLabel(level),
  color: criticalityColor(level),
  size: STEP_SIZES[index],
}));

const criticalitySteps = (): Array<GraphScaleStep> => CRITICALITIES.map((criticality, index) => ({
  value: criticality,
  label: getAssetCriticalityLabel(criticality),
  color: criticalityColor(criticality),
  size: STEP_SIZES[index],
}));

/** Bands of a count rather than the count, so a size reads as a rank the same on every graph. */
const DEPENDENT_BANDS = [
  { value: 'ten-or-more', from: 10 },
  { value: 'five-to-nine', from: 5 },
  { value: 'two-to-four', from: 2 },
  { value: 'one', from: 1 },
] as const;

const dependentBandLabel = (band: (typeof DEPENDENT_BANDS)[number]['value']): string => {
  switch (band) {
    case 'ten-or-more': return t`10 or more`;
    case 'five-to-nine': return t`5 to 9`;
    case 'two-to-four': return t`2 to 4`;
    case 'one': return t`1`;
  }
};

const dependentsScale = <TData extends { dependentCount?: number }>(): GraphScale<TData> => ({
  id: 'dependents',
  label: () => t`Assets that fall with it`,
  valueOf: ({ dependentCount }) => (dependentCount === undefined ? null : DEPENDENT_BANDS.find(({ from }) => dependentCount >= from)?.value ?? null),
  steps: () => DEPENDENT_BANDS.map(({ value }, index) => ({ value, label: dependentBandLabel(value), size: STEP_SIZES[index] })),
});

const criticalityOf = (criticality: AssetCriticality): string | null => (criticality === 'unknown' ? null : criticality);

const impactBand = (asset: SupportingAssetEntity): SeverityBand | null =>
  (asset.impact === undefined ? null : resolveSeverityBand(wholePercent(asset.impact)));

const registerPrimaryAsset = (): void => {
  registerGraphEntityType<PrimaryAssetEntity>({
    key: PRIMARY_ASSET_TYPE,
    label: () => t`Primary asset`,
    countLabel: (count) => plural(count, { one: '# primary asset', other: '# primary assets' }),
    look: { shape: 'square', icon: Building2, glyph: GLYPHS[PRIMARY_ASSET_GLYPH], color: BRAND },
    text: (asset) => ({ name: asset.name }),
    ring: { id: 'need-level', label: () => t`Overall level`, valueOf: (asset) => needLevelOf(asset.overallLevel), steps: needLevelSteps },
    facts: (asset) => [
      ...(asset.businessFunction === undefined ? [] : [{ label: t`Business function`, value: asset.businessFunction ?? t`None` }]),
      { label: t`Overall level`, value: overallLevelText(asset.overallLevel) },
      ...(asset.strengthCounts === undefined
        ? []
        : [
          { label: t`Depends on`, value: criticalImportantLabel(asset.strengthCounts.upstream) },
          { label: t`Depend on it`, value: criticalImportantLabel(asset.strengthCounts.downstream) },
        ]),
    ],
    facets: [{
      id: 'need-level',
      label: () => t`Overall level`,
      valueOf: (asset) => needLevelOf(asset.overallLevel) ?? 'none',
      options: () => [...NEED_LEVELS.map((level) => ({ value: level, label: securityNeedLabel(level) })), { value: 'none', label: t`Not set` }],
    }],
    sizeBy: [
      { id: 'need-level', label: () => t`Overall level`, valueOf: (asset) => needLevelOf(asset.overallLevel), steps: needLevelSteps },
      dependentsScale<PrimaryAssetEntity>(),
    ],
  });
};

const registerSupportingAsset = (): void => {
  registerGraphEntityType<SupportingAssetEntity>({
    key: SUPPORTING_ASSET_TYPE,
    label: () => t`Supporting asset`,
    countLabel: (count) => plural(count, { one: '# asset', other: '# assets' }),
    look: { shape: 'disc', icon: Shapes, glyph: GLYPHS.shapes, color: assetDomainColor('to_classify') },
    subtype: (asset) => {
      const glyph = categoryGlyph(asset.categoryId);
      return {
        key: `category:${asset.categoryId}`,
        label: getAssetCategoryLabel(asset.categoryId),
        look: { icon: CATEGORY_ICON[glyph], glyph: GLYPHS[glyph], color: assetDomainColor(assetDomain(asset.categoryId)) },
      };
    },
    text: (asset) => ({ name: assetNameText(asset, t`Unnamed asset`), subtitle: getAssetCategoryLabel(asset.categoryId) }),
    ring: { id: 'criticality', label: () => t`Criticality`, valueOf: (asset) => criticalityOf(asset.criticality), steps: criticalitySteps },
    facts: (asset) => [
      { label: t`Type`, value: getAssetCategoryLabel(asset.categoryId) },
      { label: t`Criticality`, value: getAssetCriticalityLabel(asset.criticality) },
      { label: t`Supports`, value: plural(asset.supportedPrimaryAssetCount, { one: '# primary asset', other: '# primary assets' }) },
      ...(asset.ownerName === null ? [] : [{ label: t`Owner`, value: asset.ownerName }]),
    ],
    facets: [
      {
        id: 'criticality',
        label: () => t`Criticality`,
        valueOf: (asset) => asset.criticality,
        options: () => [...CRITICALITIES, 'unknown' as const].map((criticality) => ({ value: criticality, label: getAssetCriticalityLabel(criticality) })),
      },
      {
        id: 'exposure',
        label: () => t`Exposure`,
        valueOf: (asset) => (asset.exposure === 'internet_facing' ? 'internet_facing' : 'not_exposed'),
        options: () => [{ value: 'internet_facing', label: t`Internet-facing` }, { value: 'not_exposed', label: t`Not internet-facing` }],
      },
      {
        id: 'shared',
        label: () => t`Primary assets supported`,
        valueOf: (asset) => (asset.supportedPrimaryAssetCount >= 2 ? 'several' : 'one'),
        options: () => [{ value: 'several', label: t`Several, a common point of failure` }, { value: 'one', label: t`One or none` }],
      },
    ],
    sizeBy: [
      { id: 'criticality', label: () => t`Criticality`, valueOf: (asset) => criticalityOf(asset.criticality), steps: criticalitySteps },
      {
        id: 'impact',
        label: () => t`Impact if compromised`,
        valueOf: impactBand,
        steps: () => (['critical', 'high', 'medium', 'low'] as const).map((band, index) => ({ value: band, label: severityBandLabel(band), color: severityColor(band), size: STEP_SIZES[index] })),
      },
      dependentsScale<SupportingAssetEntity>(),
    ],
  });
};

// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- a supporting asset node carries the asset it stands for as its data.
const supportingAsset = (node: GraphEntityNode): SupportingAssetEntity | null => (node.type === SUPPORTING_ASSET_TYPE ? node.data as SupportingAssetEntity : null);

const registerSupportingAssetBadges = (): void => {
  const appliesTo = [SUPPORTING_ASSET_TYPE];
  registerGraphBadgeProvider({
    id: 'impact',
    order: 10,
    appliesTo,
    badgesFor: (node) => {
      const asset = supportingAsset(node);
      const band = asset === null ? null : impactBand(asset);
      if (band === null) {
        return [];
      }
      const bandLabel = severityBandLabel(band);
      return [{ key: band, icon: Crown, glyph: GLYPHS[CROWN_GLYPH], tone: severityTone(band), color: severityColor(band), label: t`Impact if compromised: ${bandLabel}`, legendLabel: t`Impact if compromised` }];
    },
  });
  registerGraphBadgeProvider({
    id: 'posture',
    order: 20,
    appliesTo,
    badgesFor: (node) => {
      const score = supportingAsset(node)?.postureScore ?? null;
      if (score === null) {
        return [];
      }
      const band = postureSeverityBand(postureBandForScore(score));
      return [{ key: band, icon: Shield, glyph: GLYPHS[SHIELD_GLYPH], tone: severityTone(band), color: severityColor(band), label: postureScoreLabel(score), legendLabel: t`OpenCRQ Posture` }];
    },
  });
  registerGraphBadgeProvider({
    id: 'internet-facing',
    order: 30,
    appliesTo,
    badgesFor: (node) => (supportingAsset(node)?.exposure === 'internet_facing'
      ? [{ key: 'exposed', icon: Rss, glyph: GLYPHS[ANTENNA_GLYPH], tone: 'neutral', label: t`Internet-facing` }]
      : []),
  });
  for (const band of ['critical', 'high'] as const) {
    registerGraphBadgeProvider({
      id: `${band}-findings`,
      order: band === 'critical' ? 40 : 50,
      appliesTo,
      badgesFor: (node) => {
        const asset = supportingAsset(node);
        const count = asset === null ? 0 : band === 'critical' ? asset.criticalFindingCount : asset.highFindingCount;
        return count === 0
          ? []
          : [{ key: band, tone: severityTone(band), color: severityColor(band), value: count, label: findingCountLabel({ band, count }), legendLabel: severityBandLabel(band) }];
      },
    });
  }
};

const roleText = (link: DependencyGraphEdge): string | null => {
  const [first] = link.roles ?? [];
  const more = (link.roles?.length ?? 0) - 1;
  const label = first === undefined ? null : more > 0 ? `${getLinkRoleLabel(first)} +${more}` : getLinkRoleLabel(first);
  const merged = link.mergedCount ?? 1;
  if (merged < 2) {
    return label;
  }
  const named = label ?? t`supports`;
  return t`${named} (${merged})`;
};

const STRENGTHS: ReadonlyArray<PrimaryToPrimaryLinkStrength> = ['critical', 'important', 'minor', 'unknown'];

const STRENGTH_FAMILY: Record<PrimaryToPrimaryLinkStrength, string> = { critical: 'error', important: 'warning', minor: 'info', unknown: 'neutral' };

export const linkStrengthSteps = (): Array<GraphScaleStep> => STRENGTHS.map((strength) => ({
  value: strength,
  label: getLinkStrengthLabel(strength),
  color: strength === 'unknown' ? NEUTRAL : feedbackColor(STRENGTH_FAMILY[strength]),
  dashed: strength === 'unknown',
}));

const registerAssetLinks = (): void => {
  registerGraphLinkType<DependencyGraphEdge>({ key: 'depends_on', label: () => t`supports`, text: roleText, reads: (source, target) => t`${source} depends on ${target}` });
  registerGraphLinkType<DependencyGraphEdge>({
    key: 'primary_dependency',
    label: () => t`Between primary assets`,
    text: () => t`depends on`,
    reads: (source, target) => t`${source} depends on ${target}`,
    colorBy: [{ id: 'strength', label: () => t`Link strength`, valueOf: (link) => link.strength ?? null, steps: linkStrengthSteps }],
  });
  for (const kind of ['primary_user_of', 'reachable_from'] as const satisfies ReadonlyArray<AssetRelationKind>) {
    registerGraphLinkType<DependencyGraphEdge>({
      key: kind,
      label: () => assetRelationLegendLabel(kind),
      text: (link) => {
        const label = assetRelationKindLabel(kind);
        return link.lift === undefined ? label : `${label} · ${getAssetCriticalityLabel(link.lift)}`;
      },
    });
  }
};

/** A primary asset's page lives under its risk scope, which a graph drawn on a supporting asset's page does not carry. */
const openAsset = (node: GraphEntityNode, context: GraphActionContext, inNewTab: boolean): void => {
  const { tenantId } = context;
  if (node.type === SUPPORTING_ASSET_TYPE) {
    context.openRoute({ to: '/$tenantId/{-$organizationId}/assets/$supportingAssetId', params: { tenantId, supportingAssetId: node.id } }, inNewTab);
    return;
  }
  void trpcClient.primaryAssets.getPrimaryAsset.query({ id: node.id }).then((asset) => {
    if (asset !== null && asset !== undefined) {
      context.openRoute({
        to: '/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId',
        params: { tenantId, organizationId: asset.organizationId, primaryAssetId: node.id },
      }, inNewTab);
    }
  });
};

const ownPageReason = (node: GraphEntityNode, context: GraphActionContext): string | undefined =>
  (node.id === context.currentId ? t`This page is the asset's own` : undefined);

const registerAssetActions = (): void => {
  const appliesTo = [PRIMARY_ASSET_TYPE, SUPPORTING_ASSET_TYPE];
  registerGraphNodeAction({
    id: 'open-asset',
    order: 10,
    icon: ArrowUpRight,
    label: () => t`Open the asset`,
    appliesTo,
    disabledReason: ownPageReason,
    onSelect: (node, context) => openAsset(node, context, false),
  });
  registerGraphNodeAction({
    id: 'open-asset-in-new-tab',
    order: 11,
    icon: ExternalLink,
    label: () => t`Open in a new tab`,
    appliesTo,
    disabledReason: ownPageReason,
    onSelect: (node, context) => openAsset(node, context, true),
  });
};

export const registerAssetGraphTypes = (): void => {
  registerPrimaryAsset();
  registerSupportingAsset();
  registerSupportingAssetBadges();
  registerAssetLinks();
  registerAssetActions();
};
