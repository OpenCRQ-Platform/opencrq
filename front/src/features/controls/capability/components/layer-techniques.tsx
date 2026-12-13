import { Chip, Icon, Switch, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../../components/ui/data-table-types';
import type { HighlightedTechnique } from '../../../../components/shared/ttp-matrix-cell';
import type { CapabilityDetail } from '../types/capability';
import { CutText } from '../../../../components/shared';
import { HIGHLIGHT_CLASSES } from '../../../../components/shared/ttp-matrix-cell';
import { TtpMatrixView } from '../../../../components/shared/ttp-matrix-view';
import { DataPageLayout } from '../../../../components/ui/data-page-layout';
import { IconButtonGroup } from '../../../../components/ui/icon-button-group';
import { useTRPC } from '../../../../lib';
import { cn, getAssetCategoryLabel } from '../../../../utils';
import { unusableDurationLabel } from '../ui/unusable-duration-label';
import { tacticsByTechnique } from '../utils/layer-techniques-utils';
import { FUNCTION_COLOR } from '../utils/technique-matrix-utils';

type TechniqueRow = CapabilityDetail['rendersUnusable'][number] & { id: string };

const MATRIX_COLOR = FUNCTION_COLOR.prevent;

/** The techniques a layer keeps unreadable, as a table or on the ATT&CK matrix. */
export const LayerTechniques: FunctionComponent<{ layer: CapabilityDetail }> = ({ layer }) => {
  const trpc = useTRPC();
  const [view, setView] = useState<'table' | 'matrix'>('table');
  const [onlyLayerTactics, setOnlyLayerTactics] = useState(true);
  const { data: taxonomy } = useQuery(trpc.mitreAttack.getMatrix.queryOptions());
  const links = layer.rendersUnusable;
  const tactics = taxonomy === undefined ? undefined : tacticsByTechnique(taxonomy, links.map((link) => link.techniqueId));
  const families = layer.protectedFamilies.map(getAssetCategoryLabel).join(', ');
  const count = links.length;

  const columns: Array<ColumnDefWithOptionsHeader<TechniqueRow, unknown>> = [
    {
      id: 'externalId',
      header: t`ID`,
      size: 110,
      cell: ({ row }): ReactElement => (
        <Text as="span" variant="content-compact" className="font-mono text-default-secondary">{row.original.techniqueExternalId}</Text>
      ),
    },
    {
      id: 'name',
      header: t`Technique`,
      size: 280,
      cell: ({ row }): ReactElement => (
        <CutText value={row.original.techniqueName}>
          <Link
            to="/$tenantId/{-$organizationId}/settings/taxonomies/mitre-attack/techniques/$techniqueExternalId"
            params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', techniqueExternalId: row.original.techniqueExternalId })}
            className="text-filigran-brand-primary underline-offset-4 hover:underline"
          >
            {row.original.techniqueName}
          </Link>
        </CutText>
      ),
    },
    {
      id: 'tactics',
      header: t`Tactics`,
      size: 280,
      cell: ({ row }): ReactElement => (
        <span className="flex min-w-0 items-center gap-1 overflow-hidden">
          {(tactics?.get(row.original.techniqueId) ?? []).map((tactic) => <Chip key={tactic.id} label={tactic.name} />)}
        </span>
      ),
    },
    {
      id: 'unusableDuration',
      header: t`Stays unreadable`,
      size: 150,
      cell: ({ row }): ReactElement => <span>{unusableDurationLabel(row.original.unusableDuration)}</span>,
    },
  ];

  const highlighted: Array<HighlightedTechnique> = links.map((link) => {
    const duration = unusableDurationLabel(link.unusableDuration);
    return { id: link.techniqueId, color: MATRIX_COLOR, categoryLabel: t`Stays unreadable: ${duration}` };
  });

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Text as="h3" variant="title-xs">{t`Techniques`}</Text>
        <Text as="span" variant="content-compact" className="flex-1 text-default-secondary">
          {plural(count, { one: '# technique', other: '# techniques' })}
        </Text>
        <IconButtonGroup
          items={[
            { value: 'matrix', icon: <Icon name="columns-3" size={16} />, tooltip: t`Matrix view` },
            { value: 'table', icon: <Icon name="list" size={16} />, tooltip: t`List view` },
          ]}
          value={view}
          onChange={setView}
        />
      </div>
      {families !== '' && (
        <Text variant="content-compact" className="text-default-secondary">{t`On the asset families: ${families}.`}</Text>
      )}
      {view === 'table'
        ? (
          <DataPageLayout
            data={links.map((link) => ({ ...link, id: link.techniqueId }))}
            columns={columns}
            storageKey="layer-techniques"
            enableSorting={false}
            hideToolbar
            fixedColumnWidths
          />
        )
        : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-default-secondary">
                <span aria-hidden="true" className={cn('size-3 rounded-[var(--radius-sm)] border', HIGHLIGHT_CLASSES[MATRIX_COLOR].bg, HIGHLIGHT_CLASSES[MATRIX_COLOR].border)} />
                <Text as="span" variant="content-compact">{t`Keeps stolen data unreadable`}</Text>
              </span>
              <Switch checked={onlyLayerTactics} onCheckedChange={setOnlyLayerTactics} label={t`Only the layer's tactics`} />
            </div>
            <TtpMatrixView
              highlightedTechniques={highlighted}
              defaultColor={MATRIX_COLOR}
              filterHighlightedOnly={onlyLayerTactics}
              expandHighlightedSubTechniques
            />
          </div>
        )}
    </section>
  );
};
