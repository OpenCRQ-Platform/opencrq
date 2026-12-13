import { Chip, Icon } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import type { FunctionComponent, ReactElement, ReactNode } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../../components/ui/data-table-types';
import type { CapabilityDetail } from '../types/capability';
import type { ControlLayer } from '../hooks/use-control-layers';
import type { LayerTests } from './layer-measure-cells';
import { ControlIdPill, CutText, SectionCard, TooltipHintProvider } from '../../../../components/shared';
import { IconActions, IconActionsItem } from '../../../../components/shared/icon-actions';
import { DataPageLayout } from '../../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../../components/ui/empty-value';
import { formatNumber } from '../../../../utils/format-number';
import { strengthLabel } from '../ui/strength-label';
import { layerWarningOf } from '../utils/layer-utils';
import { namedRungsOf } from '../utils/named-rungs-utils';
import { LayerDrawer } from './layer-drawer';
import { LayerResultCount, ofInScopeText } from './layer-measure-cells';
import { LayerEditDrawer } from './layer-edit-drawer';
import { LayerWarningText } from './layer-warning';

type LayerRow = ControlLayer & { id: string };

const LevelCell: FunctionComponent<{ layer: ControlLayer }> = ({ layer }) => {
  const { detail } = layer;
  if (detail === undefined) {
    return <EmptyValue />;
  }
  if (detail.assessment === null) {
    return <span className="text-default-secondary">{t`Not assessed`}</span>;
  }
  return <CutText value={strengthLabel(detail.assessment.strengthRung, namedRungsOf(detail))} />;
};

/** A measurement figure of the layer: a dash while it loads, "Not measured" where no check measures it. */
const MeasureCell: FunctionComponent<{ layer: ControlLayer, children: (tests: LayerTests) => ReactNode }> = ({ layer, children }) => {
  if (layer.tests === undefined) {
    return <EmptyValue />;
  }
  return layer.tests === null
    ? <span className="text-default-secondary">{t`Not measured`}</span>
    : <>{children(layer.tests)}</>;
};

/**
 * The control's layers, each with its own level, measurement by findings and effect. A row opens the
 * layer's drawer, its menu the form setting its level: a layer has no page of its own.
 */
export const CapabilityLayersSection: FunctionComponent<{
  capability: CapabilityDetail,
  layers: Array<ControlLayer>,
  openLayerId: string | undefined,
  onOpenLayer: (layerId: string | undefined) => void,
}> = ({ capability, layers, openLayerId, onOpenLayer }) => {
  const [editedLayerId, setEditedLayerId] = useState<string | null>(null);
  const rows: Array<LayerRow> = layers.map((layer) => ({ ...layer, id: layer.ref.id }));
  const warningOf = (layer: ControlLayer) => (layer.detail === undefined ? null : layerWarningOf(layer.detail.assessment, capability.assessment));

  const columns: Array<ColumnDefWithOptionsHeader<LayerRow, unknown>> = [
    {
      id: 'externalId',
      header: t`ID`,
      size: 120,
      cell: ({ row }): ReactElement => <ControlIdPill externalId={row.original.ref.externalId} size="compact" />,
    },
    {
      id: 'name',
      header: t`Layer`,
      size: 260,
      cell: ({ row }): ReactElement => {
        const warning = warningOf(row.original);
        return (
          <span className="flex min-w-0 items-center gap-1.5">
            {warning !== null && <Icon name="triangle-alert" size={16} className="shrink-0 text-feedback-warning-primary" aria-label={t`Declared above its control`} />}
            <CutText value={row.original.ref.name}>
              <Link
                from="/$tenantId/{-$organizationId}/controls/$controlId"
                to="overview"
                search={{ layer: row.original.ref.id }}
                className="text-filigran-brand-primary underline-offset-4 hover:underline"
                onClick={(event) => event.stopPropagation()}
              >
                {row.original.ref.name}
              </Link>
            </CutText>
          </span>
        );
      },
    },
    {
      id: 'function',
      header: t`Function`,
      size: 110,
      cell: (): ReactElement => <Chip label={t`Protect`} />,
    },
    {
      id: 'level',
      header: t`Level`,
      size: 240,
      cell: ({ row }): ReactElement => <LevelCell layer={row.original} />,
    },
    {
      id: 'assetsTested',
      header: t`Assets tested`,
      size: 120,
      cell: ({ row }): ReactElement => (
        <MeasureCell layer={row.original}>{(tests) => <span className="tabular-nums">{ofInScopeText(tests.tested, tests.inScope)}</span>}</MeasureCell>
      ),
    },
    {
      id: 'passed',
      header: t({ message: 'Passed', context: 'layer assets' }),
      size: 100,
      cell: ({ row }): ReactElement => (
        <MeasureCell layer={row.original}>
          {(tests) => <LayerResultCount controlId={capability.id} layerId={row.original.ref.id} layerExternalId={row.original.ref.externalId} tests={tests} result="passed" />}
        </MeasureCell>
      ),
    },
    {
      id: 'failed',
      header: t({ message: 'Failed', context: 'layer assets' }),
      size: 100,
      cell: ({ row }): ReactElement => (
        <MeasureCell layer={row.original}>
          {(tests) => <LayerResultCount controlId={capability.id} layerId={row.original.ref.id} layerExternalId={row.original.ref.externalId} tests={tests} result="failed" />}
        </MeasureCell>
      ),
    },
    {
      id: 'effect',
      header: t`Effect`,
      size: 220,
      cell: ({ row }): ReactElement => {
        const { detail } = row.original;
        if (detail === undefined) {
          return <EmptyValue />;
        }
        const level = detail.assessment?.strengthRung ?? null;
        return level === null || level === 'L0'
          ? <span className="text-default-secondary">{t`None`}</span>
          : <CutText value={t`Keeps stolen data unreadable`} />;
      },
    },
    {
      id: 'techniques',
      header: t`Techniques`,
      size: 100,
      cell: ({ row }): ReactElement => (row.original.detail === undefined
        ? <EmptyValue />
        : <span className="tabular-nums">{formatNumber(row.original.detail.rendersUnusable.length)}</span>),
    },
    {
      id: 'actions',
      header: '',
      size: 56,
      enableHiding: false,
      enableResizing: false,
      // The menu renders in a portal, whose clicks still bubble to the row and would open its drawer.
      cell: ({ row }): ReactElement => (
        <div className="flex items-center justify-end" onClick={(event) => event.stopPropagation()}>
          <IconActions icon={<Icon name="ellipsis-vertical" size={16} className="text-filigran-brand-primary" />}>
            <IconActionsItem startIcon={<Icon name="pencil" size={16} />} onClick={() => setEditedLayerId(row.original.ref.id)}>
              {t`Edit`}
            </IconActionsItem>
          </IconActions>
        </div>
      ),
    },
  ];

  const openLayer = layers.find((layer) => layer.ref.id === openLayerId);
  const editedLayer = layers.find((layer) => layer.ref.id === editedLayerId);
  const warnings = layers.flatMap((layer) => {
    const warning = warningOf(layer);
    return warning === null ? [] : [{ layer, warning }];
  });

  return (
    <SectionCard title={t`Layers`}>
      {warnings.map(({ layer, warning }) => (
        <LayerWarningText key={layer.ref.id} warning={warning} layerName={layer.ref.name} controlName={capability.name} />
      ))}
      <TooltipHintProvider>
        <DataPageLayout
          data={rows}
          columns={columns}
          isLoading={false}
          storageKey="capability-layers"
          enableSorting={false}
          hideToolbar
          fixedColumnWidths
          onClickRow={(row) => onOpenLayer(row.original.ref.id)}
        />
      </TooltipHintProvider>
      {openLayer?.detail !== undefined && (
        <LayerDrawer
          control={capability}
          layer={openLayer.detail}
          tests={openLayer.tests ?? null}
          warning={warningOf(openLayer)}
          onClose={() => onOpenLayer(undefined)}
        />
      )}
      {editedLayer?.detail !== undefined && (
        <LayerEditDrawer layer={editedLayer.detail} onClose={() => setEditedLayerId(null)} />
      )}
    </SectionCard>
  );
};
