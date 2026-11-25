import { IconButton, Switch, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { ChevronDown, ChevronUp, Group, Ungroup } from 'lucide-react';
import type { FunctionComponent, ReactNode } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { AssetCategory } from '@app/module/client';
import type { LegendType, LinkKindCount, LinkKindKey, NodeTypeKey } from '../dependency-graph-legend-utils';
import { isLegendCollapsed, legendRightOffset } from '../dependency-graph-legend-utils';
import { useStoredLegendCollapsed } from '../use-legend-collapsed';
import { getAssetCategoryLabel } from '../../../utils';
import { assetRelationLegendLabel } from '../../supporting-assets/asset-relation-labels';
import { columnGraphPanel } from '../../../components/shared/column-graph';
import { LINK_INK } from '../../../components/shared/column-graph-paint';
import { PRIMARY_LINK_COLOR_PROPERTY, PRIMARY_LINK_STRENGTH_ALPHA, UNKNOWN_STRENGTH_COLOR_PROPERTY } from '../dependency-graph-utils';
import { getLinkRoleLabel } from '../link-role-labels';
import { getLinkStrengthLabel } from '../link-strength-labels';
import { DependencyGraphNodeBadge } from './dependency-graph-node-badge';

const UNDECLARED_INK = 'var(--fds-text-default-secondary)';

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
  return key.by === 'undeclared' ? <LineSample color={UNDECLARED_INK} dashed /> : <LineSample color={LINK_INK} />;
};

const linkKindId = (key: LinkKindKey): string => {
  switch (key.by) {
    case 'role': return `role:${key.role}`;
    case 'strength': return `strength:${key.strength}`;
    case 'relation': return `relation:${key.kind}`;
    case 'between_supporting':
    case 'undeclared': return key.by;
  }
};

const Section: FunctionComponent<{ title: string, children: ReactNode }> = ({ title, children }) => (
  <section className="flex flex-col gap-0.5">
    <Text as="h3" variant="content-caption" className="px-1 pt-1 text-default-secondary">{title}</Text>
    {children}
  </section>
);

interface DependencyGraphLegendPanelProps {
  /** A link or node panel is open over the canvas's right edge, which the legend then stands clear of. */
  isPanelOpen: boolean,
  types: Array<LegendType>,
  fadedTypes: ReadonlySet<NodeTypeKey>,
  onToggleFaded: (key: NodeTypeKey) => void,
  groupedCategories: ReadonlySet<AssetCategory>,
  onToggleGrouped: (categoryId: AssetCategory) => void,
  linkKinds: Array<LinkKindCount>,
  /** Left out where no asset serves a primary asset, as on the access relations. */
  sharedOnly?: { checked: boolean, count: number, onChange: (checked: boolean) => void },
}

/**
 * Laid over the graph's bottom right corner, the one its toolbars leave free: what the graph draws by
 * type and by kind of link, each counted, a type faded or folded into one node from its row.
 */
export const DependencyGraphLegendPanel: FunctionComponent<DependencyGraphLegendPanelProps> = ({
  isPanelOpen,
  types,
  fadedTypes,
  onToggleFaded,
  groupedCategories,
  onToggleGrouped,
  linkKinds,
  sharedOnly,
}) => {
  const filterCount = fadedTypes.size + groupedCategories.size + (sharedOnly?.checked === true ? 1 : 0);
  const { stored, setStored } = useStoredLegendCollapsed();
  const rootRef = useRef<HTMLDivElement>(null);
  const [canvasWidth, setCanvasWidth] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    const width = rootRef.current?.parentElement?.clientWidth ?? 0;
    // A canvas not laid out yet, as in a hidden tab, measures zero and says nothing about its width.
    setCanvasWidth(width > 0 ? width : undefined);
  }, []);
  const isCollapsed = isLegendCollapsed(stored, canvasWidth);
  const toggleLabel = isCollapsed ? t`Expand the legend` : t`Collapse the legend`;
  return (
    <div
      {...columnGraphPanel}
      ref={rootRef}
      role="region"
      aria-label={t`Graph legend`}
      style={{ right: legendRightOffset(isPanelOpen) }}
      className={`absolute bottom-[60px] z-10 flex max-h-[calc(100%-5rem-48px)] flex-col gap-2 overflow-y-auto rounded-md border border-elevation-subtle-soft bg-[var(--fds-bg-elevation-default-layer-1)] p-2 shadow-sm ${isCollapsed ? '' : 'w-[248px]'}`}
    >
      <div className="flex items-center justify-between gap-2 pl-1">
        <Text as="h2" variant="content-caption" className="font-medium text-default-primary">
          {filterCount === 0 ? t`Legend` : plural(filterCount, { one: 'Legend, # filter', other: 'Legend, # filters' })}
        </Text>
        <IconButton
          priority="tertiary"
          size="sm"
          aria-label={toggleLabel}
          aria-expanded={!isCollapsed}
          icon={isCollapsed ? <ChevronUp className="size-3.5" aria-hidden /> : <ChevronDown className="size-3.5" aria-hidden />}
          onClick={() => setStored(!isCollapsed)}
        />
      </div>
      {!isCollapsed && (
        <>
          <Section title={t`Types`}>
            {types.map((type) => {
              const label = typeLabel(type);
              const faded = fadedTypes.has(type.key);
              const { categoryId } = type;
              const grouped = categoryId !== null && groupedCategories.has(categoryId);
              return (
                <div key={type.key} className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-pressed={!faded}
                    aria-label={faded ? t`Bring back ${label}` : t`Fade ${label}`}
                    onClick={() => onToggleFaded(type.key)}
                    className={`flex min-w-0 flex-1 items-center gap-2 rounded-sm border-0 bg-transparent px-1 py-0.5 text-left text-content-caption hover:bg-hover ${faded ? 'text-default-secondary' : 'text-default-primary'}`}
                  >
                    <span className={faded ? 'opacity-40' : undefined}>
                      <DependencyGraphNodeBadge node={type.sample} size="sm" />
                    </span>
                    <span className={`min-w-0 flex-1 truncate ${faded ? 'line-through' : ''}`}>{label}</span>
                    <span className="tabular-nums text-default-secondary">{type.count}</span>
                  </button>
                  {categoryId !== null && (grouped || type.count >= 2) && (
                    <IconButton
                      priority="tertiary"
                      size="sm"
                      aria-pressed={grouped}
                      aria-label={grouped ? t`Show each ${label} again` : t`Group every ${label} into one node`}
                      icon={grouped ? <Ungroup className="size-3.5" aria-hidden /> : <Group className="size-3.5" aria-hidden />}
                      onClick={() => onToggleGrouped(categoryId)}
                    />
                  )}
                </div>
              );
            })}
          </Section>

          {sharedOnly !== undefined && (
            <div className="flex items-center justify-between gap-2 px-1">
              <Switch
                label={t`Shared assets only`}
                checked={sharedOnly.checked}
                disabled={!sharedOnly.checked && sharedOnly.count === 0}
                onCheckedChange={sharedOnly.onChange}
              />
              <span className="tabular-nums text-content-caption text-default-secondary">{sharedOnly.count}</span>
            </div>
          )}

          {linkKinds.length > 0 && (
            <Section title={t`Links`}>
              {linkKinds.map(({ key, count }) => (
                <div key={linkKindId(key)} className="flex items-center gap-2 px-1 py-0.5 text-content-caption text-default-primary">
                  {linkKindSample(key)}
                  <span className="min-w-0 flex-1 truncate">{linkKindLabel(key)}</span>
                  <span className="tabular-nums text-default-secondary">{count}</span>
                </div>
              ))}
            </Section>
          )}

          <Section title={t`Line styles`}>
            <div className="flex items-center gap-2 px-1 text-content-caption text-default-primary">
              <LineSample color={UNDECLARED_INK} dashed />
              <Trans>dashed: not declared, or strength unknown</Trans>
            </div>
            <div className="flex items-center gap-2 px-1 text-content-caption text-default-primary">
              <LineSample color={`var(${PRIMARY_LINK_COLOR_PROPERTY})`} width={2.4} opacity={PRIMARY_LINK_STRENGTH_ALPHA.minor} />
              <Trans>faint: a minor dependency</Trans>
            </div>
            <div className="flex items-center gap-2 px-1 text-content-caption text-default-primary">
              <LineSample color={`var(${PRIMARY_LINK_COLOR_PROPERTY})`} width={3.6} />
              <Trans>thick: between primary assets</Trans>
            </div>
          </Section>
        </>
      )}
    </div>
  );
};
