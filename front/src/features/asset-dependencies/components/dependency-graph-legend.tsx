import { Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { ArrowRightLeft, ArrowUp, Crown, Eye, EyeOff, Group, Rss, Shield, Ungroup } from 'lucide-react';
import type { FunctionComponent, ReactNode } from 'react';
import { ASSET_CRITICALITY_VALUES, POSTURE_BANDS, postureSeverityBand, SEVERITY_BANDS } from '@app/module/client';
import type { ColumnGraphLegendContent, ColumnGraphLegendRow, ColumnGraphLegendSection } from '../../../components/shared/column-graph-legend';
import type { LegendType, LinkKindCount, LinkKindKey, NodeTypeKey } from '../dependency-graph-legend-utils';
import type { AssetDomain } from '../dependency-graph-utils';
import { LINK_INK, MARKED_HALO_INK } from '../../../components/shared/column-graph-paint';
import { getAssetCategoryLabel, getAssetCriticalityLabel } from '../../../utils';
import { assetRelationLegendLabel } from '../../supporting-assets/asset-relation-labels';
import { severityBandFillColor, severityBandLabel } from '../../finding-score';
import { postureBandLabel } from '../../supporting-assets/components/posture-band-word';
import {
  assetDomainColor,
  criticalityRingProperty,
  PRIMARY_LINK_COLOR_PROPERTY,
  PRIMARY_LINK_STRENGTH_ALPHA,
  UNKNOWN_STRENGTH_COLOR_PROPERTY,
} from '../dependency-graph-utils';
import { SCENARIO_INK_PROPERTY, SCENARIO_LINK_WIDTH } from '../../risk-scenarios/graph/scenario-graph-paint';
import { getLinkRoleLabel } from '../link-role-labels';
import { getLinkStrengthLabel } from '../link-strength-labels';
import { assetDomainLabel } from './dependency-graph-image-caption';
import { DependencyGraphNodeBadge } from './dependency-graph-node-badge';

const UNDECLARED_INK = 'var(--fds-text-default-secondary)';
const FINDING_PILL_BANDS = ['critical', 'high'] as const;
/* eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS value, not copy */
const CURRENT_ASSET_HALO_SHADOW = `0 0 0 2px var(--fds-bg-elevation-default-layer-1), 0 0 0 4px ${MARKED_HALO_INK}`;

interface LineSampleProps {
  color: string,
  width?: number,
  dashed?: boolean,
  opacity?: number,
}

const LineSample: FunctionComponent<LineSampleProps> = ({ color, width, dashed, opacity }) => (
  <svg aria-hidden width="20" height="8" className="shrink-0">
    <line
      x1="0"
      y1="4"
      x2="20"
      y2="4"
      strokeWidth={width ?? 1.6}
      strokeDasharray={dashed === true ? '5 3' : undefined}
      opacity={opacity}
      style={{ stroke: color }}
    />
  </svg>
);

const typeLabel = (type: LegendType): string => {
  if (type.key === 'primary') {
    return t`Primary asset`;
  }
  if (type.key === 'internet') {
    return t`Not inventoried`;
  }
  if (type.key === 'scenario') {
    return t`Risk scenario`;
  }
  if (type.key === 'requirement') {
    return t`Requirement`;
  }
  return type.categoryId === null ? '' : getAssetCategoryLabel(type.categoryId);
};

const linkKindLabel = (key: LinkKindKey): string => {
  switch (key.by) {
    case 'role': return getLinkRoleLabel(key.role);
    case 'between_supporting': return t`Between supporting assets`;
    case 'strength': {
      const strength = getLinkStrengthLabel(key.strength);
      return t`Between primary assets: ${strength}`;
    }
    case 'relation': return assetRelationLegendLabel(key.kind);
    case 'scenario': return t`risk scenario targets`;
    case 'break': return t`breaks`;
    case 'undeclared': return t`not declared`;
  }
};

const linkKindSample = (key: LinkKindKey): ReactNode => {
  if (key.by === 'strength') {
    return (
      <LineSample
        color={`var(${key.strength === 'unknown' ? UNKNOWN_STRENGTH_COLOR_PROPERTY : PRIMARY_LINK_COLOR_PROPERTY})`}
        width={2.4}
        dashed={key.strength === 'unknown'}
        opacity={PRIMARY_LINK_STRENGTH_ALPHA[key.strength]}
      />
    );
  }
  if (key.by === 'scenario' || key.by === 'break') {
    return <LineSample color={`var(${SCENARIO_INK_PROPERTY})`} width={SCENARIO_LINK_WIDTH} />;
  }
  return key.by === 'undeclared' ? <LineSample color={UNDECLARED_INK} dashed /> : <LineSample color={LINK_INK} />;
};

const linkKindId = (key: LinkKindKey): string => {
  switch (key.by) {
    case 'role': return `role:${key.role}`;
    case 'strength': return `strength:${key.strength}`;
    case 'relation': return `relation:${key.kind}`;
    case 'between_supporting':
    case 'scenario':
    case 'break':
    case 'undeclared': return key.by;
  }
};

interface DependencyGraphLegendInput {
  types: ReadonlyArray<LegendType>,
  fadedTypes: ReadonlySet<NodeTypeKey>,
  onToggleFaded: (key: NodeTypeKey) => void,
  groupedTypes: ReadonlySet<NodeTypeKey>,
  onToggleGrouped: (key: NodeTypeKey) => void,
  hiddenTypes: ReadonlySet<NodeTypeKey>,
  onToggleHidden: (key: NodeTypeKey) => void,
  linkKinds: ReadonlyArray<LinkKindCount>,
  /** Left out where no asset serves a primary asset, as on the access relations. */
  sharedOnly?: { checked: boolean, count: number, onChange: (checked: boolean) => void },
  domains: ReadonlyArray<AssetDomain>,
  /** The share of an asset's domain colour its fill takes, which depends on the theme. */
  tintPercent: number,
  /** The access relations draw each asset's criticality band, which the dependencies leave to the panel. */
  hasCriticality: boolean,
  hasLift: boolean,
  hasImpact: boolean,
  hasMutualLink: boolean,
  hasMarkedAsset: boolean,
}

const typeRow = (type: LegendType, input: DependencyGraphLegendInput): ColumnGraphLegendRow => {
  const label = typeLabel(type);
  const grouped = input.groupedTypes.has(type.key);
  const hidden = input.hiddenTypes.has(type.key);
  return {
    id: type.key,
    label,
    swatch: <DependencyGraphNodeBadge node={type.sample} size="sm" />,
    count: type.count,
    faded: input.fadedTypes.has(type.key),
    onToggleFaded: () => input.onToggleFaded(type.key),
    hidden,
    actions: [
      ...(type.groupable && (grouped || type.count >= 2)
        ? [{
          id: 'group',
          label: grouped ? t`Show each ${label} again` : t`Group every ${label} into one node`,
          icon: grouped ? <Ungroup className="size-3.5" aria-hidden /> : <Group className="size-3.5" aria-hidden />,
          pressed: grouped,
          onSelect: () => input.onToggleGrouped(type.key),
        }]
        : []),
      {
        id: 'hide',
        label: hidden ? t`Show every ${label} again` : t`Hide every ${label}`,
        icon: hidden ? <Eye className="size-3.5" aria-hidden /> : <EyeOff className="size-3.5" aria-hidden />,
        pressed: hidden,
        onSelect: () => input.onToggleHidden(type.key),
      },
    ],
  };
};

const dot = (color: string): ReactNode => <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: color }} />;

/** What a dependency graph draws, by type and by kind of link, each counted, and how its nodes and lines are painted. */
export const dependencyGraphLegend = (input: DependencyGraphLegendInput): ColumnGraphLegendContent => {
  const sections: Array<ColumnGraphLegendSection> = [];
  sections.push({
    id: 'types',
    title: t`Types`,
    rows: [
      ...input.types.map((type) => typeRow(type, input)),
      ...(input.hasMarkedAsset
        ? [{
          id: 'marked',
          label: t`this asset`,
          swatch: (
            <span
              aria-hidden
              className="mx-1 size-2.5 rounded-full border-2"
              style={{ borderColor: `var(${criticalityRingProperty('unknown')})`, boxShadow: CURRENT_ASSET_HALO_SHADOW }}
            />
          ),
        }]
        : []),
      ...(input.sharedOnly === undefined
        ? []
        : [{
          id: 'shared-only',
          label: t`Assets shared by several primary assets`,
          count: input.sharedOnly.count,
          toggle: {
            checked: input.sharedOnly.checked,
            disabled: input.sharedOnly.count === 0,
            onChange: input.sharedOnly.onChange,
            hint: t`Keeps the supporting assets that serve two primary assets or more in the risk scope, the common points of failure.`,
          },
        }]),
    ],
  });
  if (input.domains.length > 0) {
    sections.push({
      id: 'domains',
      title: t`Domains`,
      rows: input.domains.map((domain) => ({
        id: domain,
        label: assetDomainLabel(domain),
        swatch: (
          <span
            aria-hidden
            className="size-3 rounded-full border-2"
            style={{ borderColor: assetDomainColor(domain), backgroundColor: `color-mix(in srgb, ${assetDomainColor(domain)} ${input.tintPercent}%, transparent)` }}
          />
        ),
      })),
    });
  }
  if (input.hasCriticality) {
    sections.push({
      id: 'criticality',
      title: t`Criticality`,
      rows: [
        ...[...ASSET_CRITICALITY_VALUES].reverse().map((band) => ({
          id: band,
          label: getAssetCriticalityLabel(band),
          swatch: dot(`var(${criticalityRingProperty(band)})`),
        })),
        ...(input.hasLift
          ? [{ id: 'lift', label: t`given by the assigned user`, swatch: <ArrowUp className="size-3 text-default-primary" strokeWidth={3} aria-hidden /> }]
          : []),
      ],
    });
  }
  if (input.hasImpact) {
    sections.push({
      id: 'impact',
      title: t`Impact if compromised`,
      rows: SEVERITY_BANDS.map((band) => ({
        id: band,
        label: severityBandLabel(band),
        swatch: <Crown className="size-[13px]" strokeWidth={2.25} style={{ color: severityBandFillColor(band) }} aria-hidden />,
      })),
    });
  }
  sections.push({
    id: 'posture',
    title: t`OpenCRQ Posture`,
    rows: [
      ...POSTURE_BANDS.map((band) => ({
        id: band,
        label: postureBandLabel(band),
        swatch: <Shield className="size-[13px]" strokeWidth={2.25} style={{ color: severityBandFillColor(postureSeverityBand(band)) }} aria-hidden />,
      })),
      {
        id: 'internet-facing',
        label: t`Internet-facing`,
        swatch: <Rss className="size-[13px] text-[color:var(--fds-icon-default)]" strokeWidth={2.25} aria-hidden />,
      },
    ],
  });
  sections.push({
    id: 'findings',
    title: t`Findings`,
    rows: FINDING_PILL_BANDS.map((band) => ({
      id: band,
      label: severityBandLabel(band),
      swatch: (
        <Text
          as="span"
          variant="content-caption"
          aria-hidden
          className="inline-flex h-3.5 min-w-4 items-center justify-center rounded-full px-1 font-bold text-[color:var(--fds-text-negative-primary)]"
          style={{ backgroundColor: severityBandFillColor(band) }}
        >
          {band === 'critical' ? 1 : 3}
        </Text>
      ),
    })),
  });
  sections.push({
    id: 'links',
    title: t`Links`,
    rows: [
      ...input.linkKinds.map(({ key, count }) => ({ id: linkKindId(key), label: linkKindLabel(key), swatch: linkKindSample(key), count })),
      ...(input.hasMutualLink
        ? [{ id: 'mutual', label: t`support each other`, swatch: <ArrowRightLeft className="size-3.5" aria-hidden /> }]
        : []),
      { id: 'dashed', label: t`dashed: not declared, or strength unknown`, swatch: <LineSample color={UNDECLARED_INK} dashed /> },
      {
        id: 'faint',
        label: t`faint: a minor dependency`,
        swatch: <LineSample color={`var(${PRIMARY_LINK_COLOR_PROPERTY})`} width={2.4} opacity={PRIMARY_LINK_STRENGTH_ALPHA.minor} />,
      },
      { id: 'thick', label: t`thick: between primary assets`, swatch: <LineSample color={`var(${PRIMARY_LINK_COLOR_PROPERTY})`} width={3.6} /> },
    ],
  });
  return { sections };
};
