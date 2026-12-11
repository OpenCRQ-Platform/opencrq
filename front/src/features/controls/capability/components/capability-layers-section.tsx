import { Chip, Icon, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { useState } from 'react';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../../components/ui/data-table-types';
import type { CapabilityDetail } from '../types/capability';
import type { ControlLayer } from '../hooks/use-control-layers';
import { ControlIdPill, SectionCard } from '../../../../components/shared';
import { IconActions, IconActionsItem } from '../../../../components/shared/icon-actions';
import { DataPageLayout } from '../../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../../components/ui/empty-value';
import { formatNumber } from '../../../../utils/format-number';
import { strengthLabel } from '../ui/strength-label';
import { layerWarningOf } from '../utils/layer-utils';
import { namedRungsOf } from '../utils/named-rungs-utils';
import { splitFirstSentence } from '../utils/first-sentence';
import { LayerDrawer } from './layer-drawer';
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
  const declaredBy = detail.lastAssessedBy?.name ?? null;
  return (
    <span className="flex flex-col whitespace-normal">
      <span>{strengthLabel(detail.assessment.strengthRung, namedRungsOf(detail))}</span>
      {declaredBy !== null && <Text as="span" variant="content-caption" className="text-default-secondary">{t`Declared by ${declaredBy}`}</Text>}
    </span>
  );
};

const MeasurementCell: FunctionComponent<{ layer: ControlLayer }> = ({ layer }) => {
  const { tests } = layer;
  if (tests === undefined) {
    return <EmptyValue />;
  }
  if (tests === null) {
    return <span className="text-default-secondary">{t`Not measured`}</span>;
  }
  const tested = formatNumber(tests.tested);
  const inScope = formatNumber(tests.inScope);
  return (
    <span className="flex flex-col gap-1">
      <span>{plural(tests.inScope, { one: `${tested} asset tested of #`, other: `${tested} assets tested of ${inScope}` })}</span>
      {tests.tested > 0 && (
        <span className="flex gap-1">
          <Chip severity="low" label={plural(tests.passed, { one: '# passed', other: '# passed' })} />
          <Chip severity="critical" label={plural(tests.failed, { one: '# failed', other: '# failed' })} />
        </span>
      )}
    </span>
  );
};

/**
 * The control's layers, each with its own level, measurement and effect. A row opens the layer's
 * drawer, its menu the form setting its level: a layer has no page of its own.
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
      size: 320,
      cell: ({ row }): ReactElement => {
        const warning = warningOf(row.original);
        return (
          <span className="flex flex-col gap-0.5 whitespace-normal">
            <span className="flex items-center gap-1.5">
              {warning !== null && <Icon name="triangle-alert" size={16} className="shrink-0 text-feedback-warning-primary" aria-label={t`Declared above its control`} />}
              <span>{row.original.ref.name}</span>
            </span>
            {row.original.detail !== undefined && (
              <Text as="span" variant="content-caption" className="text-default-secondary">{splitFirstSentence(row.original.detail.description).first}</Text>
            )}
          </span>
        );
      },
    },
    {
      id: 'function',
      header: t`Function`,
      size: 120,
      cell: (): ReactElement => <Chip label={t`Protect`} />,
    },
    {
      id: 'level',
      header: t`Level`,
      size: 240,
      cell: ({ row }): ReactElement => <LevelCell layer={row.original} />,
    },
    {
      id: 'measurement',
      header: t`OpenAEV measurement`,
      size: 220,
      cell: ({ row }): ReactElement => <MeasurementCell layer={row.original} />,
    },
    {
      id: 'effect',
      header: t`Effect`,
      size: 180,
      cell: ({ row }): ReactElement => {
        const count = row.original.detail?.rendersUnusable.length;
        return (
          <span className="flex flex-col">
            <span>{t`Keeps stolen data unreadable`}</span>
            {count !== undefined && (
              <Text as="span" variant="content-caption" className="text-default-secondary">{plural(count, { one: '# technique', other: '# techniques' })}</Text>
            )}
          </span>
        );
      },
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
