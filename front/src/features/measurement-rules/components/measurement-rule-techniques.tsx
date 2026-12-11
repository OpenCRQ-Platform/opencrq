import { Checkbox, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { CatalogueEdgeFunction } from '@app/module/client';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { RuleTechnique } from '../measurement-rules-utils';
import { CutText, TooltipHintProvider } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { useTRPC } from '../../../lib';
import { edgeFunctionLabel } from '../../controls/capability/ui/function-badge';
import { tacticNamesByTechnique } from '../../finding-detail/attack-groups-utils';
import { MonoChip } from '../../finding-detail/ui/mono-chip';
import { isRuleTechniqueSelected, ruleTechniqueKey, toggleRuleTechnique } from '../measurement-rules-utils';

interface EdgeRow {
  id: string,
  externalId: string,
  name: string,
  tactics: string,
  function: CatalogueEdgeFunction,
  selected: boolean,
}

const openedThroughLabel = ({ externalId, function: fn }: EdgeRow): string => {
  const functionLabel = edgeFunctionLabel(fn);
  return t`Opens ${externalId} through ${functionLabel}`;
};

const columns = (onToggle: (row: EdgeRow) => void): Array<ColumnDefWithOptionsHeader<EdgeRow, unknown>> => [
  {
    id: 'selected',
    accessorFn: (row) => (row.selected ? 0 : 1),
    header: '',
    size: 48,
    cell: ({ row }): ReactElement => (
      <Checkbox
        checked={row.original.selected}
        aria-label={openedThroughLabel(row.original)}
        onClick={(event) => event.stopPropagation()}
        onCheckedChange={() => onToggle(row.original)}
      />
    ),
  },
  { id: 'externalId', accessorKey: 'externalId', header: t`ID`, size: 110, cell: ({ row }): ReactElement => <MonoChip>{row.original.externalId}</MonoChip> },
  { id: 'name', accessorKey: 'name', header: t`Technique`, size: 220, cell: ({ row }): ReactElement => <CutText value={row.original.name} /> },
  { id: 'tactics', accessorKey: 'tactics', header: t`Tactics`, size: 200, cell: ({ row }): ReactElement => <CutText value={row.original.tactics} /> },
  {
    id: 'function',
    accessorFn: (row) => edgeFunctionLabel(row.function),
    header: t`Function`,
    size: 210,
    cell: ({ row }): ReactElement => <CutText value={edgeFunctionLabel(row.original.function)} />,
  },
];

interface MeasurementRuleTechniquesProps {
  capabilityId: string | null,
  /** The control or layer as the drawer names it. */
  capabilityLabel: string | null,
  value: ReadonlyArray<RuleTechnique>,
  onChange: (techniques: Array<RuleTechnique>) => void,
}

/** The techniques a misconfiguration rule says its defect opens, picked among its target's catalogue edges. */
export const MeasurementRuleTechniques: FunctionComponent<MeasurementRuleTechniquesProps> = ({ capabilityId, capabilityLabel, value, onChange }) => {
  const trpc = useTRPC();
  const { data: edges } = useQuery({
    ...trpc.measurementRules.getCapabilityTechniques.queryOptions({ capabilityId: capabilityId ?? '' }),
    enabled: capabilityId !== null,
  });
  const { data: matrix } = useQuery(trpc.mitreAttack.getMatrix.queryOptions());
  const tactics = matrix === undefined ? new Map<string, Array<string>>() : tacticNamesByTechnique(matrix);
  const rows = (edges ?? []).map((edge): EdgeRow => ({
    id: ruleTechniqueKey(edge),
    externalId: edge.techniqueExternalId,
    name: edge.name,
    tactics: (tactics.get(edge.mitreTechniqueId) ?? []).join(', '),
    function: edge.function,
    selected: isRuleTechniqueSelected(value, edge),
  }));
  const toggle = (row: EdgeRow) => onChange(toggleRuleTechnique(value, { techniqueExternalId: row.externalId, function: row.function }));
  const selectedCount = rows.filter((row) => row.selected).length;
  const edgeCount = rows.length;

  return (
    <section className="flex flex-col gap-3" aria-labelledby="measurement-rule-techniques">
      <div className="flex flex-col gap-1">
        <Text as="h3" variant="title-xs" id="measurement-rule-techniques">{t`Techniques it opens`}</Text>
        <Text variant="content-compact" className="text-default-secondary">
          {capabilityLabel === null
            ? t`Choose the control or layer first: a rule names only techniques it acts on.`
            : t`Among the techniques ${capabilityLabel} acts on, one row per technique and function. Each one shows on the TTP matrix of an asset carrying this misconfiguration.`}
        </Text>
      </div>
      {capabilityId !== null && (
        <TooltipHintProvider>
          <DataPageLayout
            data={rows}
            columns={columns(toggle)}
            storageKey="measurement-rule-techniques"
            isLoading={edges === undefined}
            fixedColumnWidths
            initialSorting={[{ id: 'externalId', desc: false }]}
            initialPageSize={10}
            search={{ placeholder: t`Search techniques`, texts: (row) => [row.externalId, row.name, row.tactics, edgeFunctionLabel(row.function)] }}
            leftHeaderContent={(
              <Text variant="content-compact" className="text-default-secondary">
                <Trans>{selectedCount} of {edgeCount} selected</Trans>
              </Text>
            )}
            onClickRow={({ original }) => toggle(original)}
          />
        </TooltipHintProvider>
      )}
    </section>
  );
};
