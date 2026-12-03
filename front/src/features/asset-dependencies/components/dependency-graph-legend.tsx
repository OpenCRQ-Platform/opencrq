import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import type { ColumnGraphLegendContent, ColumnGraphLegendRow, ColumnGraphLegendSection } from '../../../components/shared/column-graph-legend';
import type { LegendBadge } from '../../../components/shared/graph-entity-render';
import type { LegendType, LinkKindCount, LinkKindKey, NodeTypeKey } from '../dependency-graph-legend-utils';
import { Icon } from '@filigran/design-system';
import { badgesLegendSections } from '../../../components/shared/graph-entity-render';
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
const INTERNET_LOOK = { shape: 'disc', icon: 'earth', color: UNDECLARED_INK } as const;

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
          icon: grouped ? <Icon name="chevrons-up-down" size={24} /> : <Icon name="chevrons-down-up" size={24} />,
          pressed: grouped,
          onSelect: () => input.onToggleGrouped(type.key),
        }]
        : []),
      {
        id: 'hide',
        label: hidden ? t`Show` : t`Hide`,
        icon: hidden ? <Icon name="eye" size={24} /> : <Icon name="eye-off" size={24} />,
        pressed: hidden,
        onSelect: () => input.onToggleHidden(type.key),
      },
    ],
  };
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
  sections.push(...badgesLegendSections(input.badges));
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
        ? [{ id: 'mutual', label: t`support each other`, swatch: <Icon name="arrow-right-left" size={16} className="size-3.5" /> }]
        : []),
      { id: 'dashed', label: t`dashed: not declared, or closing a loop`, swatch: <LineSample color={UNDECLARED_INK} dashed /> },
    ],
  });
  return { sections };
};
