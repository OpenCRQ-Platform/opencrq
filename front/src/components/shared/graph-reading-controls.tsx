import { t } from '@lingui/core/macro';
import { Palette } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ColumnGraphLegendRow, ColumnGraphLegendSection } from './column-graph-legend';
import type { ToolbarAction, ToolbarMenuEntry } from './column-graph-toolbar';
import type { GraphScaleStep } from './graph-entity-types';
import type { GraphTheme } from './graph-entity-paint';
import type { GraphReading } from './graph-reading';
import { SAME_AS_NODE_SIZE } from './graph-reading';
import { graphEntityType } from './graph-entity-types';
import { graphLinkType } from './graph-link-types';
import { cssGraphColor } from './graph-entity-paint';

export interface OfferedScale {
  id: string,
  label: string,
  steps: ReadonlyArray<GraphScaleStep>,
}

const distinct = (scales: ReadonlyArray<OfferedScale>): Array<OfferedScale> =>
  scales.filter((scale, index) => scales.findIndex((other) => other.id === scale.id) === index);

/** The size scales the entity types drawn declare, the first type's wording for a scale several share. */
export const offeredSizeScales = (entityTypes: Iterable<string>): Array<OfferedScale> => distinct([...entityTypes].flatMap((key) =>
  (graphEntityType(key)?.sizeBy ?? []).map((scale) => ({ id: scale.id, label: scale.label(), steps: scale.steps() }))));

export const offeredColorScales = (linkTypes: Iterable<string>): Array<OfferedScale> => distinct([...linkTypes].flatMap((key) =>
  (graphLinkType(key)?.colorBy ?? []).map((scale) => ({ id: scale.id, label: scale.label(), steps: scale.steps() }))));

/** The rings of the entity types drawn, one per type that has one. */
export const offeredRings = (entityTypes: Iterable<string>): Array<OfferedScale & { typeLabel: string }> => [...entityTypes].flatMap((key) => {
  const type = graphEntityType(key);
  return type?.ring === undefined ? [] : [{ id: `${key}:${type.ring.id}`, label: type.ring.label(), typeLabel: type.label(), steps: type.ring.steps() }];
});

const choices = (scales: ReadonlyArray<OfferedScale>, current: string | null, neutral: string, choose: (id: string | null) => void): Array<ToolbarMenuEntry> => [
  { id: 'neutral', label: neutral, checked: current === null, onSelect: () => choose(null) },
  ...scales.map((scale) => ({ id: scale.id, label: scale.label, checked: current === scale.id, onSelect: () => choose(scale.id) })),
];

/** In the View group: what the links' colour and the nodes' size carry. `null` when nothing drawn offers a choice. */
export const readingToolbarAction = (
  linkScales: ReadonlyArray<OfferedScale>,
  sizeScales: ReadonlyArray<OfferedScale>,
  reading: GraphReading,
  onChange: (change: Partial<GraphReading>) => void,
  /** Offers the weight in the forces, greyed out with `disabledReason` while the forces do not place the nodes. */
  weight?: { disabledReason?: string },
): ToolbarAction | null => {
  if (linkScales.length === 0 && sizeScales.length === 0) {
    return null;
  }
  return {
    id: 'reading',
    group: 'view',
    priority: 1,
    label: t`Link colour and node size`,
    icon: <Palette className="size-4" aria-hidden />,
    menu: [
      ...(linkScales.length === 0 ? [] : [{
        id: 'link-colour',
        label: t`Link colour`,
        entries: choices(linkScales, reading.linkColor, t`Neutral`, (linkColor) => onChange({ linkColor })),
      }]),
      ...(sizeScales.length === 0 ? [] : [{
        id: 'node-size',
        label: t`Node size`,
        entries: choices(sizeScales, reading.nodeSize, t`Uniform`, (nodeSize) => onChange({ nodeSize })),
      }]),
      ...(sizeScales.length === 0 || weight === undefined ? [] : [{
        id: 'node-weight',
        label: t`Weight in the forces`,
        disabledReason: weight.disabledReason,
        entries: [
          { id: 'equal', label: t`Equal`, checked: reading.nodeWeight === null, onSelect: () => onChange({ nodeWeight: null }) },
          { id: SAME_AS_NODE_SIZE, label: t`Same as node size`, checked: reading.nodeWeight === SAME_AS_NODE_SIZE, onSelect: () => onChange({ nodeWeight: SAME_AS_NODE_SIZE }) },
          ...sizeScales.map((scale) => ({ id: scale.id, label: scale.label, checked: reading.nodeWeight === scale.id, onSelect: () => onChange({ nodeWeight: scale.id }) })),
        ],
      }]),
    ],
  };
};

const lineSwatch = (color: string, dashed: boolean): ReactNode => (
  <svg aria-hidden width="20" height="8" className="shrink-0">
    <line x1="0" y1="4" x2="20" y2="4" strokeWidth={2.4} strokeDasharray={dashed ? '5 3' : undefined} style={{ stroke: color }} />
  </svg>
);

const NEUTRAL_INK = 'var(--fds-text-default-secondary)';
const SIZE_SWATCH_PX = 12;

const sizeSwatch = (size: number): ReactNode => (
  <span aria-hidden className="flex size-5 shrink-0 items-center justify-center">
    <span className="rounded-full border-[1.5px]" style={{ width: SIZE_SWATCH_PX * size * 0.7, height: SIZE_SWATCH_PX * size * 0.7, borderColor: NEUTRAL_INK }} />
  </span>
);

const ringSwatch = (color: string): ReactNode => (
  <span aria-hidden className="mx-1 size-3 shrink-0 rounded-full border-[3px]" style={{ borderColor: color }} />
);

const stepRows = (scale: OfferedScale, swatch: (step: GraphScaleStep) => ReactNode): Array<ColumnGraphLegendRow> =>
  scale.steps.map((step) => ({ id: step.value, label: step.label, swatch: swatch(step) }));

const ringSection = (ring: OfferedScale & { typeLabel: string }, theme: GraphTheme): ColumnGraphLegendSection => {
  const { typeLabel, label } = ring;
  return {
    id: `ring:${ring.id}`,
    title: t`${typeLabel}: ${label}`,
    rows: stepRows(ring, (step) => ringSwatch(step.color === undefined ? NEUTRAL_INK : cssGraphColor(step.color, theme))),
  };
};

const linkColourSection = (scale: OfferedScale, theme: GraphTheme): ColumnGraphLegendSection => {
  const { label } = scale;
  return {
    id: 'link-colour',
    title: t`Link colour: ${label}`,
    rows: stepRows(scale, (step) => lineSwatch(step.color === undefined ? NEUTRAL_INK : cssGraphColor(step.color, theme), step.dashed === true)),
  };
};

const nodeSizeSection = (scale: OfferedScale): ColumnGraphLegendSection => {
  const { label } = scale;
  return { id: 'node-size', title: t`Node size: ${label}`, rows: stepRows(scale, (step) => sizeSwatch(step.size ?? 1)) };
};

/** The legend shows the scale of every parameter in force, and the ring of each type drawn. */
export const readingLegendSections = (
  rings: ReadonlyArray<OfferedScale & { typeLabel: string }>,
  linkScale: OfferedScale | undefined,
  sizeScale: OfferedScale | undefined,
  theme: GraphTheme,
): Array<ColumnGraphLegendSection> => [
  ...rings.map((ring) => ringSection(ring, theme)),
  ...(linkScale === undefined ? [] : [linkColourSection(linkScale, theme)]),
  ...(sizeScale === undefined ? [] : [nodeSizeSection(sizeScale)]),
];
