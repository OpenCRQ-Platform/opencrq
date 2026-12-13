import { Button, Chip, Paper, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement, ReactNode } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../../components/ui/data-table-types';
import type { CapabilityDetail } from '../types/capability';
import type { ControlLayer } from '../hooks/use-control-layers';
import type { LayerWarning } from '../utils/layer-utils';
import { ControlIdPill, CutText, DisplayDrawer, TooltipHintProvider } from '../../../../components/shared';
import { DataPageLayout } from '../../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../../components/ui/empty-value';
import { formatDate } from '../../../../utils/date-utils';
import { groupCrosswalkByFramework } from '../utils/crosswalk-frameworks';
import { namedRungsOf } from '../utils/named-rungs-utils';
import { namedRungScale, strengthLabel } from '../ui/strength-label';
import { LayerMeasuredAssets } from './layer-measured-assets';
import { LayerResultCount, ofInScopeText } from './layer-measure-cells';
import { LayerTechniques } from './layer-techniques';
import { LayerWarningText } from './layer-warning';

const Tile: FunctionComponent<{ label: string, children: ReactNode }> = ({ label, children }) => (
  <Paper elevation={1} className="flex min-w-0 flex-col gap-2 p-4">
    <Text as="span" variant="content-caption" className="uppercase text-default-secondary">{label}</Text>
    {children}
  </Paper>
);

const TileFigure: FunctionComponent<{ children: ReactNode }> = ({ children }) => (
  <Text as="span" variant="title-md" className="tabular-nums">{children}</Text>
);

const Section: FunctionComponent<{ title: string, action?: ReactNode, children: ReactNode }> = ({ title, action, children }) => (
  <section className="flex flex-col gap-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Text as="h3" variant="title-xs">{title}</Text>
      {action}
    </div>
    {children}
  </section>
);

type LevelRow = { id: string, name: string, meaning: string, isCurrent: boolean };
type CrosswalkRow = { id: string, framework: string, code: string };

const levelColumns = (): Array<ColumnDefWithOptionsHeader<LevelRow, unknown>> => [
  // A level's name and meaning wrap rather than being cut: two names differ only past their first words,
  // the reader needs the whole sentence, and the scale has a handful of rows.
  { id: 'name', header: t`Level`, size: 220, cell: ({ row }): ReactElement => <span className="block whitespace-normal">{row.original.name}</span> },
  {
    id: 'meaning',
    header: t`What it means`,
    size: 420,
    cell: ({ row }): ReactElement => <span className="block whitespace-normal">{row.original.meaning}</span>,
  },
  {
    id: 'current',
    header: () => <span className="sr-only">{t`Current level`}</span>,
    optionsHeader: () => t`Current level`,
    size: 90,
    cell: ({ row }): ReactElement | null => (row.original.isCurrent ? <Chip severity="low" label={t`Current`} /> : null),
  },
];

const crosswalkColumns = (): Array<ColumnDefWithOptionsHeader<CrosswalkRow, unknown>> => [
  { id: 'framework', header: t`Framework`, size: 260, cell: ({ row }): ReactElement => <CutText value={row.original.framework} /> },
  {
    id: 'code',
    header: t`Code`,
    size: 160,
    cell: ({ row }): ReactElement => <Text as="span" variant="content-compact" className="font-mono">{row.original.code}</Text>,
  },
];

/** What findings measured of the layer: its figures, how they count, and the assets behind them. */
const MeasuredByFindings: FunctionComponent<{ control: CapabilityDetail, layer: CapabilityDetail, tests: ControlLayer['tests'] }> = ({ control, layer, tests }) => {
  if (tests === null || tests === undefined) {
    return (
      <Section title={t`Measured by findings`}>
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>No finding measures this layer: its declared level and coverage count for every asset.</Trans>
        </Text>
      </Section>
    );
  }
  const reach = Math.round(tests.reach * 100);
  const resultProps = { controlId: control.id, layerId: layer.id, layerExternalId: layer.externalId, tests };
  return (
    <Section
      title={t`Measured by findings`}
      action={(
        <Button asChild priority="secondary" size="sm">
          <Link
            from="/$tenantId/{-$organizationId}/controls/$controlId"
            to="/$tenantId/{-$organizationId}/controls/$controlId/findings"
            params={{ controlId: control.id }}
            search={{ countsAgainst: layer.id }}
          >
            <Trans>Open the layer's findings</Trans>
          </Link>
        </Button>
      )}
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Tile label={t`Assets tested`}><TileFigure>{ofInScopeText(tests.tested, tests.inScope)}</TileFigure></Tile>
        <Tile label={t({ message: 'Passed', context: 'layer assets' })}><TileFigure><LayerResultCount {...resultProps} result="passed" /></TileFigure></Tile>
        <Tile label={t({ message: 'Failed', context: 'layer assets' })}><TileFigure><LayerResultCount {...resultProps} result="failed" /></TileFigure></Tile>
        <Tile label={t`Not tested`}><TileFigure>{ofInScopeText(tests.inScope - tests.tested, tests.inScope)}</TileFigure></Tile>
        <Tile label={t`Reach of a pass`}><TileFigure>{t`${reach}%`}</TileFigure></Tile>
      </div>
      <Text variant="content-compact" className="text-default-secondary">
        {t`A pass counts for the ${reach}% of an asset the check reaches (its TLS services, not its SSH or IKE flows), the rest at the declared coverage. A failed asset counts as not protected, an untested or expired one at the declared coverage.`}
      </Text>
      <LayerMeasuredAssets layerId={layer.id} layerExternalId={layer.externalId} />
    </Section>
  );
};

/**
 * What a layer holds, read-only: its level and effect, what findings measured of it, its levels,
 * techniques and crosswalk. The form setting its level is the row's Edit.
 */
export const LayerDrawer: FunctionComponent<{
  control: CapabilityDetail,
  layer: CapabilityDetail,
  tests: ControlLayer['tests'],
  warning: LayerWarning | null,
  onClose: () => void,
}> = ({ control, layer, tests, warning, onClose }) => {
  const named = namedRungsOf(layer);
  const scale = namedRungScale(named);
  const level = layer.assessment?.strengthRung ?? null;
  const declaredBy = layer.lastAssessedBy?.name ?? null;
  const declaredAt = layer.lastAssessedAt === null ? null : formatDate(layer.lastAssessedAt);
  const controlName = control.name;
  const hasEffect = level !== null && level !== 'L0';
  const levels: Array<LevelRow> = (scale ?? []).map(({ rung, name, meaning }) => ({ id: rung, name, meaning, isCurrent: rung === level }));
  const crosswalk: Array<CrosswalkRow> = groupCrosswalkByFramework(layer.crosswalk)
    .flatMap((group) => group.externalIds.map((code) => ({ id: `${group.framework}:${code}`, framework: group.label, code })));

  return (
    <DisplayDrawer
      open
      onClose={onClose}
      size="lg"
      title={layer.name}
      overline={t`Layer of ${controlName}`}
      badge={<ControlIdPill externalId={layer.externalId} size="compact" />}
    >
      <TooltipHintProvider>
        <div className="flex flex-col gap-6">
          {warning !== null && <LayerWarningText warning={warning} layerName={layer.name} controlName={control.name} elevation={1} />}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Tile label={t`Level`}>
              <Text as="span" variant="content-base-medium">{level === null ? t`Not assessed` : strengthLabel(level, named)}</Text>
            </Tile>
            <Tile label={t({ message: 'Declared', context: 'layer level' })}>
              {declaredAt === null
                ? <EmptyValue />
                : <Text as="span" variant="content-base-medium">{declaredBy === null ? declaredAt : t`${declaredAt} by ${declaredBy}`}</Text>}
            </Tile>
            <Tile label={t`Function`}>
              <span><Chip label={t`Protect`} /></span>
            </Tile>
            <Tile label={t`Effect at this level`}>
              <Text as="span" variant="content-base-medium">{hasEffect ? t`Keeps stolen data unreadable` : t`None`}</Text>
              {hasEffect && (
                <Text as="span" variant="content-compact" className="text-default-secondary">
                  {t`Against harvest now, decrypt later only: the data taken stays unreadable beyond the day a quantum computer can decrypt.`}
                </Text>
              )}
            </Tile>
          </div>

          <MeasuredByFindings control={control} layer={layer} tests={tests} />

          {levels.length > 0 && (
            <Section title={t`Levels`}>
              <DataPageLayout data={levels} columns={levelColumns()} storageKey="layer-levels" enableSorting={false} hideToolbar fixedColumnWidths />
            </Section>
          )}

          <LayerTechniques layer={layer} />

          {crosswalk.length > 0 && (
            <Section title={t`Crosswalk to external frameworks`}>
              <DataPageLayout data={crosswalk} columns={crosswalkColumns()} storageKey="layer-crosswalk" enableSorting={false} hideToolbar fixedColumnWidths />
            </Section>
          )}
        </div>
      </TooltipHintProvider>
    </DisplayDrawer>
  );
};
