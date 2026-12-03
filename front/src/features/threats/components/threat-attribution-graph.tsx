import { plural, t } from '@lingui/core/macro';
import type { ThreatEntityType } from '@app/module/client';
import { useParams } from '@tanstack/react-router';
import type { FunctionComponent, ReactNode } from 'react';
import { useEffect, useState } from 'react';
import type { Curve, Point } from '../../../components/shared/column-graph-geometry';
import type { ColumnGraphLinkTarget, ColumnGraphSelectionLabels, ColumnGraphView, PlacedNode } from '../../../components/shared/column-graph';
import type { GraphEntityNode } from '../../../components/shared/graph-entity-types';
import type { ThreatEntity } from '../threat-entity-registrations';
import type { AttributionGraphColumn, AttributionGraphLink, AttributionGraphNode } from './threat-attribution-graph-utils';
import type { AttributionReference } from './threat-overview-utils';
import { Text } from '@filigran/design-system';
import { useTheme } from '../../../providers/theme-provider';
import { ColumnGraph, columnGraphNodeItem, LEVEL_DISTANCE } from '../../../components/shared/column-graph';
import { createEntityPainter, entityCard, entityTypesLegendSection, registeredNodeActions, withBadgesLegend } from '../../../components/shared/graph-entity-render';
import { GraphEntityPanelHeader } from '../../../components/shared/graph-entity-panel-header';
import { paintTechnicalNode } from '../../../components/shared/graph-entity-paint';
import { LAYERS_GLYPH } from '../../../components/shared/graph-technical-nodes';
import { useGraphActionContext } from '../../../components/shared/use-graph-action-context';
import { boxesClearOfEachOther, curveMidpoint, endTangent, trimCurve } from '../../../components/shared/column-graph-geometry';
import {
  ARROW_LENGTH,
  captionUnit,
  fitLabel,
  GLYPH_SIZE,
  HALO_ALPHA,
  LABEL_OFFSET,
  LINK_COLOR_PROPERTY,
  LINK_INK,
  LINK_INK_ALPHA,
  LINK_WIDTH,
  linkInk,
  NODE_RADIUS,
  paintArrowHead,
  paintHalo,
  paintNodeCaption,
  readCanvasColor,
  TINT_ALPHA,
} from '../../../components/shared/column-graph-paint';
import { LineSample } from '../../asset-dependencies/components/dependency-graph-legend';
import { Panel } from '../../asset-dependencies/components/primary-asset-graph-panels';
import { GraphLinkPanelHeader } from '../../../components/shared/graph-link-panel-header';
import { ATTRIBUTED_TO_LINK } from '../threat-entity-registrations';
import { ATTRIBUTION_ROW_GAP, buildAttributionGraph, MARKED_REACH } from './threat-attribution-graph-utils';
import { threatEntityTypeLabel } from './threat-type-badge';

/** The card grows with its longest column, so a long one is not shrunk to fit, up to the most a half-width card should take. */
const MIN_GRAPH_HEIGHT = 360;
const MAX_GRAPH_HEIGHT = 640;
/** Room for the column headings above the drawing and the last captions under it. */
const GRAPH_FRAME_HEIGHT = 170;
/** The width of the controls on the canvas's left, which the framing keeps the drawing clear of. */
/** Half the widest a caption is drawn at a text scale of one, which a pill beside its node stays clear of. */
const CAPTION_HALF_WIDTH = 75;
/** In screen pixels, so a pill and a column heading read at any zoom. */
const PILL_TEXT_PX = 10;
const PILL_HEIGHT_PX = 18;
const PILL_PADDING_PX = 8;
const PILL_GAP_PX = 4;
const HEADING_TEXT_PX = 11;
const HEADING_TOP_PX = 22;
const HEADING_COUNT_GAP_PX = 6;
/** Two ends closer than this across are one column, which an arc joins rather than a curve between columns. */
const SAME_COLUMN_SPAN = NODE_RADIUS * 2;
/* eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS value, not copy */
const SUBTLE_BORDER = '1px solid var(--fds-border-elevation-subtle-soft)';

const threatSelectionLabels = (): ColumnGraphSelectionLabels => ({
  nodes: (nodeCount) => plural(nodeCount, { one: '# threat', other: '# threats' }),
  links: (linkCount) => plural(linkCount, { one: '# link', other: '# links' }),
  selected: (selectedCount, total) => plural(total, { one: `${selectedCount} of # threat selected`, other: `${selectedCount} of # threats selected` }),
  showHidden: (hiddenCount) => plural(hiddenCount, { one: 'Show the hidden threat (#)', other: 'Show the hidden threats (#)' }),
});

/** `null` for a fold, which stands for no threat. */
const entityOf = (node: AttributionGraphNode): GraphEntityNode | null => {
  if (node.kind === 'fold') {
    return null;
  }
  const data: ThreatEntity = { id: node.id, name: node.name, entityType: node.entityType };
  return { id: node.id, type: node.entityType, data };
};

interface ThreatAttributionGraphProps {
  threat: AttributionReference,
  attributedTo: ReadonlyArray<AttributionReference>,
  attributedFrom: ReadonlyArray<AttributionReference>,
  /** The types whose column shows every threat; held by the caller, so it outlives the graph. */
  expanded: ReadonlySet<ThreatEntityType>,
  onExpand: (entityType: ThreatEntityType) => void,
}

const columnHeading = (entityType: ThreatEntityType): string => {
  switch (entityType) {
    case 'campaign':
      return t`Campaigns`;
    case 'intrusion-set':
      return t`Intrusion sets`;
    case 'threat-actor':
      return t`Threat actors`;
  }
};

const foldName = (node: AttributionGraphNode): string => {
  const count = node.foldedCount;
  switch (node.entityType) {
    case 'campaign':
      return plural(count, { one: '# campaign', other: '# campaigns' });
    case 'intrusion-set':
      return plural(count, { one: '# intrusion set', other: '# intrusion sets' });
    case 'threat-actor':
      return plural(count, { one: '# threat actor', other: '# threat actors' });
  }
};

const nodeReach = (node: AttributionGraphNode): number => (node.isCurrent ? MARKED_REACH : NODE_RADIUS);

const textUnit = (globalScale: number, emphasised = false): number => captionUnit(globalScale, emphasised);

/** What is stroked: the curve short of the head on the threat it is attributed to. */
const lineOf = (curve: Curve): Curve => trimCurve(curve, 0, ARROW_LENGTH);

const graphSignature = (nodes: ReadonlyArray<AttributionGraphNode>, links: ReadonlyArray<AttributionGraphLink>): string => [
  ...nodes.map((node) => [node.id, node.kind, node.name, node.foldedCount, node.level, node.pinnedY].join(':')),
  ...links.map((link) => `${link.id}:${link.source}:${link.target}`),
].sort().join('|');

/**
 * One pill per bundle, where its links meet: on the link itself when it is alone or runs within a
 * column, else halfway across, level with the threat the bundle converges on.
 */
const bundleAnchor = (curves: ReadonlyArray<Curve>, hub: Point, halfWidth: number, unit: number): Point => {
  const [first] = curves;
  if (Math.abs(first.end.x - first.start.x) < SAME_COLUMN_SPAN) {
    const middle = curveMidpoint(lineOf(first));
    return { x: Math.max(middle.x, hub.x + CAPTION_HALF_WIDTH * unit + halfWidth), y: middle.y };
  }
  if (curves.length === 1) {
    return curveMidpoint(lineOf(first));
  }
  return { x: (first.start.x + first.end.x) / 2, y: hub.y };
};

/**
 * The current threat's attributions as a star around it: one column per type, an arrow from each
 * threat attributed to the one it is attributed to, one "Attributed to" pill per bundle of arrows. A
 * click selects a threat and opens its panel, or unfolds the column a fold node stands for.
 */
export const ThreatAttributionGraph: FunctionComponent<ThreatAttributionGraphProps> = ({
  threat,
  attributedTo,
  attributedFrom,
  expanded,
  onExpand,
}) => {
  const { effectiveTheme } = useTheme();
  const { organizationId } = useParams({ strict: false });
  const actionContext = useGraphActionContext({ surface: 'threat-attributions', organizationId, currentId: threat.id });
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [fitSignal, setFitSignal] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null);

  // The overlay covers the page, so the key that leaves every other overlay has to leave this one.
  useEffect(() => {
    if (!isFullScreen) {
      return;
    }
    const leave = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        setIsFullScreen(false);
        setFitSignal((signal) => signal + 1);
      }
    };
    window.addEventListener('keydown', leave);
    return () => window.removeEventListener('keydown', leave);
  }, [isFullScreen]);

  const { nodes, links, columns } = buildAttributionGraph(threat, attributedTo, attributedFrom, expanded);
  const longestColumn = Math.max(...columns.map((column) => nodes.filter((node) => node.level === column.level).length));
  const graphHeight = Math.min(MAX_GRAPH_HEIGHT, Math.max(MIN_GRAPH_HEIGHT, longestColumn * ATTRIBUTION_ROW_GAP + GRAPH_FRAME_HEIGHT));

  const palette = {
    surface: readCanvasColor('--fds-bg-elevation-default-layer-1', '#ffffff'),
    glyph: readCanvasColor('--fds-text-default-secondary', '#52514e'),
    label: readCanvasColor('--fds-text-default-primary', '#0b0b0b'),
    border: readCanvasColor('--fds-border-elevation-subtle-soft', '#cfcdc5'),
    fold: readCanvasColor('--fds-border-elevation-subtle', '#cfcdc5'),
    accent: readCanvasColor('--fds-color-filigran-brand-primary', '#0079a8'),
    edge: readCanvasColor(LINK_COLOR_PROPERTY, '#0079a8'),
    pill: readCanvasColor('--fds-color-feedback-neutral-secondary', '#62636a'),
    icon: readCanvasColor('--fds-icon-default', '#0b0b0b'),
    pillInk: readCanvasColor('--fds-text-negative-primary', '#18191b'),
  };
  const painter = createEntityPainter(effectiveTheme, { surface: palette.surface, pillText: palette.pillInk, neutral: palette.icon });
  const selected = nodes.find((node) => node.id === selectedId && node.kind === 'threat');
  const selectedEntity = selected === undefined ? null : entityOf(selected);

  const selectedLink = selectedLinkId === null ? undefined : links.find((link) => link.id === selectedLinkId);
  const linkEnd = (id: string) => {
    const node = nodes.find((candidate) => candidate.id === id);
    const entity = node === undefined ? null : entityOf(node);
    return { node: entity, name: node?.name ?? '', onSelect: node === undefined || entity === null ? undefined : () => activate(node) };
  };

  const activate = (node: AttributionGraphNode | undefined): void => {
    setSelectedLinkId(null);
    if (node === undefined) {
      setSelectedId(null);
      return;
    }
    if (node.kind === 'fold') {
      onExpand(node.entityType);
      return;
    }
    setSelectedId(node.id === selectedId ? null : node.id);
  };

  const paintNode = (node: PlacedNode<AttributionGraphNode>, ctx: CanvasRenderingContext2D, globalScale: number, hoveredNodeId: string | null): void => {
    const x = node.x ?? 0;
    const y = node.y ?? 0;
    const hovered = hoveredNodeId === node.id;
    const isSelected = node.id === selectedId;
    const entity = entityOf(node);
    ctx.save();
    if (entity === null) {
      paintTechnicalNode(ctx, x, y, NODE_RADIUS, LAYERS_GLYPH, { outline: hovered ? palette.accent : palette.fold, glyph: palette.glyph, surface: palette.surface, glyphSize: GLYPH_SIZE });
    } else {
      if (isSelected) {
        paintHalo(ctx, x, y, painter.reach(entity), painter.corner(entity), { color: palette.accent, alpha: HALO_ALPHA[effectiveTheme] });
      }
      painter.paint(ctx, x, y, entity, { globalScale });
    }
    paintNodeCaption(ctx, x, y + nodeReach(node) + LABEL_OFFSET, textUnit(globalScale, hovered || isSelected), {
      name: node.kind === 'fold' ? foldName(node) : node.name,
      weight: hovered || isSelected || node.isCurrent ? '600' : '500',
      nameInk: isSelected ? palette.surface : palette.label,
      highlight: isSelected ? palette.accent : null,
      type: node.kind === 'fold' ? t`Click to expand` : threatEntityTypeLabel(node.entityType),
      typeInk: node.kind === 'fold' ? palette.accent : palette.glyph,
    });
    ctx.restore();
  };

  const paintLink = (
    _link: AttributionGraphLink,
    curve: Curve,
    ctx: CanvasRenderingContext2D,
    globalScale: number,
    _hoveredNodeId: string | null,
    _route?: unknown,
    _direction?: unknown,
    pointed = false,
  ): void => {
    const ink = linkInk({ width: LINK_WIDTH, alpha: LINK_INK_ALPHA }, globalScale, { emphasised: false, pointed });
    const line = trimCurve(curve, 0, ink.arrow?.length ?? 0);
    ctx.save();
    ctx.globalAlpha = ink.alpha;
    ctx.strokeStyle = palette.edge;
    ctx.fillStyle = palette.edge;
    ctx.lineWidth = ink.width;
    ctx.beginPath();
    ctx.moveTo(line.start.x, line.start.y);
    ctx.bezierCurveTo(line.c1.x, line.c1.y, line.c2.x, line.c2.y, line.end.x, line.end.y);
    ctx.stroke();
    if (ink.arrow !== null) {
      paintArrowHead(ctx, curve.end, endTangent(curve), ink.arrow);
    }
    ctx.restore();
  };

  const paintPills = (
    ctx: CanvasRenderingContext2D,
    globalScale: number,
    view: ColumnGraphView<AttributionGraphNode, AttributionGraphLink>,
  ): Array<ColumnGraphLinkTarget> => {
    const screenPx = 1 / globalScale;
    const current = view.nodes.find((node) => node.isCurrent);
    const bundles = new Map<string, Array<Curve>>();
    const firstLinkOf = new Map<string, string>();
    for (const { link, curve } of view.links) {
      if (curve !== null) {
        bundles.set(link.bundle, [...(bundles.get(link.bundle) ?? []), curve]);
        if (!firstLinkOf.has(link.bundle)) {
          firstLinkOf.set(link.bundle, link.id);
        }
      }
    }
    const text = t`Attributed to`;
    // eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS font shorthand, not copy
    ctx.font = `500 ${PILL_TEXT_PX * screenPx}px sans-serif`;
    const halfWidth = (ctx.measureText(text).width + PILL_PADDING_PX * 2 * screenPx) / 2;
    const halfHeight = (PILL_HEIGHT_PX * screenPx) / 2;
    const margin = (PILL_GAP_PX / 2) * screenPx;
    const pills = boxesClearOfEachOther([...bundles.values()].map((curves) => {
      const anchor = bundleAnchor(curves, { x: current?.x ?? 0, y: current?.y ?? 0 }, halfWidth, textUnit(globalScale));
      return { box: { ...anchor, halfWidth: halfWidth + margin, halfHeight: halfHeight + margin } };
    }));
    for (const { box } of pills) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(box.x - halfWidth, box.y - halfHeight, halfWidth * 2, halfHeight * 2, halfHeight);
      ctx.fillStyle = palette.surface;
      ctx.fill();
      ctx.fillStyle = palette.pill;
      ctx.globalAlpha = TINT_ALPHA[effectiveTheme];
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = screenPx;
      ctx.strokeStyle = palette.border;
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = palette.label;
      ctx.fillText(text, box.x, box.y);
      ctx.restore();
    }
    const linkIds = [...firstLinkOf.values()];
    return pills.flatMap(({ box }, index) => {
      const linkId = linkIds[index];
      return linkId === undefined ? [] : [{ linkId, box: { x: box.x, y: box.y, halfWidth, halfHeight } }];
    });
  };

  /** Pinned to the top of the canvas, so a column stays named however far the reader pans down. */
  const paintHeadings = (ctx: CanvasRenderingContext2D, screenPx: number, view: ColumnGraphView<AttributionGraphNode, AttributionGraphLink>): void => {
    const top = view.screenToGraph(0, HEADING_TOP_PX).y;
    for (const column of columns) {
      const x = view.nodes.find((node) => node.level === column.level)?.fx;
      if (x !== undefined) {
        paintHeading(ctx, screenPx, column, x, top);
      }
    }
  };

  const paintHeading = (ctx: CanvasRenderingContext2D, screenPx: number, column: AttributionGraphColumn, x: number, top: number): void => {
    const heading = columnHeading(column.entityType).toLocaleUpperCase();
    const count = String(column.count);
    ctx.save();
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    // eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS font shorthand, not copy
    const headingFont = `500 ${HEADING_TEXT_PX * screenPx}px sans-serif`;
    // eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS font shorthand, not copy
    const countFont = `600 ${HEADING_TEXT_PX * screenPx}px sans-serif`;
    ctx.font = countFont;
    const countWidth = ctx.measureText(count).width;
    const gap = HEADING_COUNT_GAP_PX * screenPx;
    ctx.font = headingFont;
    const shown = fitLabel(ctx, heading, LEVEL_DISTANCE - countWidth - gap * 3);
    const headingWidth = ctx.measureText(shown).width;
    const left = x - (headingWidth + gap + countWidth) / 2;
    ctx.font = headingFont;
    ctx.fillStyle = palette.glyph;
    ctx.fillText(shown, left, top);
    ctx.font = countFont;
    ctx.fillStyle = palette.label;
    ctx.fillText(count, left + headingWidth + gap, top);
    ctx.restore();
  };

  const paintOverlay = (
    ctx: CanvasRenderingContext2D,
    globalScale: number,
    view: ColumnGraphView<AttributionGraphNode, AttributionGraphLink>,
  ): Array<ColumnGraphLinkTarget> => {
    const targets = paintPills(ctx, globalScale, view);
    paintHeadings(ctx, 1 / globalScale, view);
    return targets;
  };

  const nodeCard = (node: AttributionGraphNode): ReactNode => {
    const entity = entityOf(node);
    return entity === null ? null : entityCard(painter, entity);
  };

  const byId = new Map([...attributedTo, ...attributedFrom].map((other) => [other.id, other]));
  const neighbours = [...byId.values()].filter((other) => other.id !== threat.id);
  const isTarget = new Set(attributedTo.map((other) => other.id));
  const isSource = new Set(attributedFrom.map((other) => other.id));
  const threatName = threat.name;
  const named = (ids: Set<string>): string => neighbours.filter((other) => ids.has(other.id)).map((other) => other.name).join(', ');
  /** How the threat is linked to the page's own, which the canvas tells by its arrows. */
  const relationsOf = (id: string): Array<string> => {
    if (id === threat.id) {
      const targets = named(isTarget);
      const sources = named(isSource);
      return [...(targets === '' ? [] : [t`Attributed to ${targets}`]), ...(sources === '' ? [] : [t`Attributed to it: ${sources}`])];
    }
    return [...(isSource.has(id) ? [t`attributed to ${threatName}`] : []), ...(isTarget.has(id) ? [t`${threatName} is attributed to it`] : [])];
  };
  const accessibleSentence = (node: AttributionGraphNode): string => {
    const title = `${node.name}, ${threatEntityTypeLabel(node.entityType)}`;
    return node.id === threat.id
      ? `${[`${title}, ${t`this threat`}`, ...relationsOf(node.id)].join('. ')}.`
      : [title, ...relationsOf(node.id)].join(', ');
  };
  const threatNodes = nodes.filter((node) => node.kind === 'threat');

  const legend = {
    sections: [
      entityTypesLegendSection(threatNodes.flatMap((node) => {
        const entity = entityOf(node);
        return entity === null ? [] : [entity];
      })),
      {
        id: 'links',
        title: t`Links`,
        rows: [{ id: 'attributed-to', label: t`Attributed to`, swatch: <LineSample color={LINK_INK} />, count: links.length }],
      },
    ],
  };

  const graph = (
    <ColumnGraph
      nodes={nodes}
      links={links}
      signature={graphSignature(nodes, links)}
      columnGap={ATTRIBUTION_ROW_GAP}
      nodeReach={nodeReach}
      paintNode={paintNode}
      paintLink={paintLink}
      paintOverlay={paintOverlay}
      onNodeClick={activate}
      onLinkClick={(link) => {
        setSelectedId(null);
        setSelectedLinkId(link.id === selectedLinkId ? null : link.id);
      }}
      onNodeDoubleClick={(node) => {
        if (node.kind === 'fold') {
          onExpand(node.entityType);
        }
      }}
      nodeCard={nodeCard}
      nodeHalo={(node) => {
        const entity = entityOf(node);
        return entity === null ? { color: palette.accent, corner: null } : { color: painter.look(entity).color, corner: painter.corner(entity) };
      }}
      nodeName={(node) => (node.kind === 'fold' ? foldName(node) : node.name)}
      nodeMenu={(node) => {
        const entity = entityOf(node);
        return { name: node.name, actions: entity === null ? [] : registeredNodeActions(entity, actionContext) };
      }}
      followedNodeId={selectedId}
      selection={{
        current: selectedLinkId !== null ? { kind: 'link', id: selectedLinkId } : (selectedId === null ? null : { kind: 'node', id: selectedId }),
        labels: threatSelectionLabels(),
        isSelectable: (node) => node.kind === 'threat',
        nodeType: (node) => (node.kind === 'fold' ? null : { id: node.entityType, label: threatEntityTypeLabel(node.entityType) }),
      }}
      fitSignal={fitSignal}
      isFullScreen={isFullScreen}
      onToggleFullScreen={() => {
        setIsFullScreen((current) => !current);
        setFitSignal((signal) => signal + 1);
      }}
      height={isFullScreen ? undefined : graphHeight}
      markedNodeId={threat.id}
      hideRoots={[threat.id]}
      centreOnMarkedLabel={t`Centre on this threat`}
      toolbar={{ legend: withBadgesLegend(legend, threatNodes.flatMap((node) => {
        const entity = entityOf(node);
        return entity === null ? [] : [{ nodeId: node.id, entity }];
      }), effectiveTheme) }}
      accessibleLabel={t`Attributions of ${threatName}`}
      accessibleItems={threatNodes.map((node) => (
        <li key={node.id}>
          <button type="button" aria-pressed={selectedId === node.id} onClick={() => activate(node)} {...columnGraphNodeItem(node.id)}>
            {accessibleSentence(node)}
          </button>
        </li>
      ))}
    />
  );

  return (
    <div
      className={`@container relative flex flex-col ${isFullScreen ? 'fixed inset-0 z-50 bg-[var(--fds-bg-elevation-default-layer-1)]' : ''}`}
      style={{ borderTop: SUBTLE_BORDER }}
    >
      {graph}
      {selectedEntity !== null && (
        <Panel label={t`Selected threat`}>
          <GraphEntityPanelHeader
            node={selectedEntity}
            place={{ surface: 'threat-attributions', organizationId, currentId: threat.id }}
            onClose={() => setSelectedId(null)}
          />
          {selected !== undefined && relationsOf(selected.id).length > 0 && (
            <Text variant="content-compact" className="m-0 px-3.5 pb-3 text-default-secondary">{relationsOf(selected.id).join(', ')}</Text>
          )}
        </Panel>
      )}
      {selectedLink !== undefined && (
        <Panel label={t`Selected link`}>
          <GraphLinkPanelHeader
            type={ATTRIBUTED_TO_LINK}
            source={linkEnd(selectedLink.source)}
            target={linkEnd(selectedLink.target)}
            onClose={() => setSelectedLinkId(null)}
          />
        </Panel>
      )}
    </div>
  );
};
