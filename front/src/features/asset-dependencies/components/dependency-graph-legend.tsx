import { Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { ArrowRightLeft, ChevronsDownUp, ChevronsUpDown, Earth, Eye, EyeOff } from 'lucide-react';
import type { FunctionComponent, ReactNode } from 'react';
import type { ColumnGraphLegendContent, ColumnGraphLegendRow, ColumnGraphLegendSection } from '../../../components/shared/column-graph-legend';
import type { GraphBadge } from '../../../components/shared/graph-badges';
import type { LegendType, LinkKindCount, LinkKindKey, NodeTypeKey } from '../dependency-graph-legend-utils';
import { linkKindKeyId } from '../dependency-graph-legend-utils';
import { LINK_INK, MARKED_HALO_INK } from '../../../components/shared/column-graph-paint';
import { GraphEntitySwatch } from '../../../components/shared/graph-entity-swatch';
import { graphLinkType } from '../../../components/shared/graph-link-types';
import { assetRelationLegendLabel } from '../../supporting-assets/asset-relation-labels';
import { criticalityRingProperty } from '../dependency-graph-utils';
import { getLinkRoleLabel } from '../link-role-labels';
import { getLinkStrengthLabel } from '../link-strength-labels';

const UNDECLARED_INK = 'var(--fds-text-default-secondary)';
/* eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS value, not copy */
const CURRENT_ASSET_HALO_SHADOW = `0 0 0 2px var(--fds-bg-elevation-default-layer-1), 0 0 0 4px ${MARKED_HALO_INK}`;
const INTERNET_LOOK = { shape: 'disc', icon: Earth, color: UNDECLARED_INK } as const;

interface LineSampleProps {
  color: string,
  width?: number,
  dashed?: boolean,
  opacity?: number,
}

export const LineSample: FunctionComponent<LineSampleProps> = ({ color, width, dashed, opacity }) => (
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

export const legendLinkLabel = (key: LinkKindKey): string => {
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
    case 'type': return graphLinkType(key.type)?.label() ?? key.type;
  }
};

/** A badge drawn on the nodes, once per kind, with what it stands for. */
export interface LegendBadge {
  key: string,
  label: string,
  icon?: GraphBadge['icon'],
  /** A CSS colour, a variable for a token. */
  color: string,
  /** Shows the pill a badge with a value is drawn as. */
  pill: boolean,
  /** The nodes carrying it, which a click on its row selects. */
  nodeIds: Array<string>,
}

interface DependencyGraphLegendInput {
  types: ReadonlyArray<LegendType>,
  fadedTypes: ReadonlySet<NodeTypeKey>,
  onToggleFaded: (key: NodeTypeKey) => void,
  groupedTypes: ReadonlySet<NodeTypeKey>,
  onToggleGrouped: (key: NodeTypeKey) => void,
  hiddenTypes: ReadonlySet<NodeTypeKey>,
  onToggleHidden: (key: NodeTypeKey) => void,
  badges: ReadonlyArray<LegendBadge>,
  /** The rings of the types drawn, and the scales of the link colour and node size in force. */
  readingSections: ReadonlyArray<ColumnGraphLegendSection>,
  linkKinds: ReadonlyArray<LinkKindCount>,
  hasMutualLink: boolean,
  hasMarkedAsset: boolean,
}

const typeRow = (type: LegendType, input: DependencyGraphLegendInput): ColumnGraphLegendRow => {
  const label = type.look === null ? t`Not inventoried` : type.label;
  const grouped = input.groupedTypes.has(type.key);
  const hidden = input.hiddenTypes.has(type.key);
  return {
    id: type.key,
    label: grouped ? t`Group: ${label}` : label,
    swatch: type.look === null ? <GraphEntitySwatch look={INTERNET_LOOK} size="xs" dashed /> : <GraphEntitySwatch look={type.look} size="xs" />,
    count: type.count,
    faded: input.fadedTypes.has(type.key),
    onToggleFaded: () => input.onToggleFaded(type.key),
    hidden,
    actions: [
      ...(type.groupable && (grouped || type.count >= 2)
        ? [{
          id: 'group',
          label: grouped ? t`Ungroup` : t`Group by type`,
          icon: grouped ? <ChevronsUpDown aria-hidden /> : <ChevronsDownUp aria-hidden />,
          pressed: grouped,
          onSelect: () => input.onToggleGrouped(type.key),
        }]
        : []),
      {
        id: 'hide',
        label: hidden ? t`Show` : t`Hide`,
        icon: hidden ? <Eye aria-hidden /> : <EyeOff aria-hidden />,
        pressed: hidden,
        onSelect: () => input.onToggleHidden(type.key),
      },
    ],
  };
};

const badgeSwatch = (badge: LegendBadge): ReactNode => {
  if (badge.pill) {
    return (
      <Text
        as="span"
        variant="content-caption"
        aria-hidden
        className="inline-flex h-3.5 min-w-4 items-center justify-center rounded-full px-1 font-bold text-[color:var(--fds-text-negative-primary)]"
        style={{ backgroundColor: badge.color }}
      >
        1
      </Text>
    );
  }
  if (badge.icon === undefined) {
    return <span aria-hidden className="mx-1 size-2 rounded-full" style={{ backgroundColor: badge.color }} />;
  }
  return <badge.icon className="size-[13px]" strokeWidth={2.25} style={{ color: badge.color }} aria-hidden />;
};

/** What a dependency graph draws, by type and by kind of link, each counted, and how its nodes and lines are painted. */
export const dependencyGraphLegend = (input: DependencyGraphLegendInput): ColumnGraphLegendContent => {
  const sections: Array<ColumnGraphLegendSection> = [{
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
    ],
  }];
  sections.push(...input.readingSections);
  if (input.badges.length > 0) {
    sections.push({
      id: 'badges',
      title: t`Badges`,
      rows: input.badges.map((badge) => ({ id: badge.key, label: badge.label, swatch: badgeSwatch(badge), count: badge.nodeIds.length, selects: badge.nodeIds })),
    });
  }
  sections.push({
    id: 'links',
    title: t`Links`,
    rows: input.linkKinds.map(({ key, count }) => ({
      id: linkKindKeyId(key),
      label: legendLinkLabel(key),
      swatch: key.by === 'undeclared' || (key.by === 'type' && graphLinkType(key.type)?.derived === true)
        ? <LineSample color={UNDECLARED_INK} dashed />
        : <LineSample color={LINK_INK} />,
      count,
    })),
  });
  sections.push({
    id: 'line-styles',
    title: t`Line styles`,
    rows: [
      ...(input.hasMutualLink
        ? [{ id: 'mutual', label: t`support each other`, swatch: <ArrowRightLeft className="size-3.5" aria-hidden /> }]
        : []),
      { id: 'dashed', label: t`dashed: not declared, or closing a loop`, swatch: <LineSample color={UNDECLARED_INK} dashed /> },
    ],
  });
  return { sections };
};
