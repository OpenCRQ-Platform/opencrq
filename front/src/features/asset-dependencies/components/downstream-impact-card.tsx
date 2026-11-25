import { Spinner } from '@filigran/design-system';
import { DataTable } from '@filigran/ui';
import type { ColumnDefWithOptionsHeader } from '@filigran/ui';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { compareText } from '@app/utils/text-fold';
import { useNavigate } from '@tanstack/react-router';
import { getPaginationRowModel, getSortedRowModel } from '@tanstack/react-table';
import type { SupportToPrimaryLinkRole } from '@app/module/client';
import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS } from '@app/module/client';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import type { ChainStrength, FlaggedHit } from '../downstream-impact-utils';
import { SectionCard } from '../../../components';
import { getDataTableI18nKey } from '../../../components/ui/data-table-i18n';
import { useTenant } from '../../../providers/tenant-provider';
import { withTextAwareSorting } from '../../../utils/table-sorting-utils';
import { chainStrength, compareHits, downstreamImpact, flagLoops, NOT_QUALIFIED, pathLabel, requirementsAtStakeThrough } from '../downstream-impact-utils';
import { getLinkStrengthLabel } from '../link-strength-labels';
import { getLinkRoleLabel } from '../link-role-labels';
import { formatList } from '../../../utils/format-list';
import { requirementsAtStake } from '../primary-asset-graph-utils';
import { usePrimaryAssetChain } from '../use-primary-asset-chain';
import { chipClassName, StrengthChip } from './primary-asset-graph-card';
import { DependencyLoops, isLoop } from './dependency-loops';
import { RequirementsAtStakeList } from './requirements-at-stake-list';

const STRENGTH_ORDER: Record<ChainStrength, number> = { critical: 0, important: 1, minor: 2, unknown: 3, [NOT_QUALIFIED]: 4 };

interface DownstreamImpactCardProps {
  /** The asset the page is about, primary or supporting. */
  assetId: string,
  organizationId: string,
  /** On a supporting asset, the primary assets of this risk scope it supports. */
  directPrimaryAssetIds?: ReadonlyArray<string>,
  /** The roles of those links, which carry no strength: they stand in the weakest link's column. */
  directRoles?: ReadonlyMap<string, ReadonlyArray<SupportToPrimaryLinkRole>>,
  /** Set when a supporting asset reaches several risk scopes, one card each. */
  title?: string,
  requirementsTitle?: string,
}

type HitRow = FlaggedHit & { id: string, name: string, trail: string, strength: ChainStrength };

/**
 * Most of what a minor or unknown link carries is noise for "what stops", so the card opens on the two
 * others, and on what a supporting asset supports directly.
 */
const SHOWN_BY_DEFAULT: Array<ChainStrength> = ['critical', 'important', NOT_QUALIFIED];
const CHIP_ORDER: Array<ChainStrength> = [...PRIMARY_TO_PRIMARY_LINK_STRENGTHS, NOT_QUALIFIED];

/** Answers "if this asset stops, what is hit": the primary assets depending on it at any distance, and the requirements on them. */
export const DownstreamImpactCard: FunctionComponent<DownstreamImpactCardProps> = ({ assetId, organizationId, directPrimaryAssetIds, directRoles, title: givenTitle, requirementsTitle: givenRequirementsTitle }) => {
  const navigate = useNavigate();
  const { tenantId } = useTenant();
  const chain = usePrimaryAssetChain(organizationId);
  const [shown, setShown] = useState<ReadonlyArray<ChainStrength>>(SHOWN_BY_DEFAULT);
  const title = givenTitle ?? t`If this asset stops`;
  const requirementsTitle = givenRequirementsTitle ?? t`Requirements at stake`;

  if (chain === null) {
    return (
      <SectionCard title={title}>
        <div className="flex justify-center p-6"><Spinner /></div>
      </SectionCard>
    );
  }

  const names = new Map(chain.assets.map((asset) => [asset.id, asset.name]));
  const nameOf = (id: string): string => names.get(id) ?? '';
  const walk = downstreamImpact(chain.links, assetId, directPrimaryAssetIds);
  const hits = flagLoops(chain.links, walk, assetId, directPrimaryAssetIds);
  const loops = hits.filter(isLoop);
  const allRows: Array<HitRow> = hits
    .map((hit) => ({
      ...hit,
      id: hit.assetId,
      name: nameOf(hit.assetId),
      trail: pathLabel(hit, nameOf),
      strength: chainStrength(hit),
    }))
    .sort((first, second) => compareHits(first, second) || compareText(first.name, second.name));
  const rows = allRows.filter((row) => shown.includes(row.strength));
  const hiddenCount = allRows.length - rows.length;
  const toggle = (strength: ChainStrength): void => setShown(shown.includes(strength)
    ? shown.filter((candidate) => candidate !== strength)
    : CHIP_ORDER.filter((candidate) => candidate === strength || shown.includes(candidate)));
  const notQualifiedCount = allRows.filter((row) => row.strength === NOT_QUALIFIED).length;
  const atStake = directPrimaryAssetIds === undefined
    ? requirementsAtStake(chain.model, assetId)
    : requirementsAtStakeThrough(chain.model, directPrimaryAssetIds);

  // Sized for an 800 px window, which the table widens in proportion on a wider one.
  const columns: Array<ColumnDefWithOptionsHeader<HitRow, unknown>> = [
    {
      id: 'asset',
      header: t`Primary asset`,
      accessorFn: (row) => row.name,
      size: 190,
      cell: ({ row }): ReactElement => {
        const { loopPath } = row.original;
        if (loopPath === null) {
          return <span className="font-medium">{row.original.name}</span>;
        }
        const through = loopPath.slice(1, -1).map(nameOf).join(' → ');
        return (
          <span className="flex flex-col items-start gap-0.5">
            <span className="font-medium">{row.original.name}</span>
            <span className="txt-sub-content text-default-secondary" title={through === '' ? undefined : through}>
              {directPrimaryAssetIds === undefined
                ? <Trans>Loop: also upstream of this asset</Trans>
                : <Trans>Loop: a primary asset it supports depends on it</Trans>}
            </span>
          </span>
        );
      },
    },
    {
      id: 'distance',
      header: t`Distance`,
      accessorFn: (row) => row.distance,
      size: 80,
      cell: ({ row }): ReactElement => <span>{plural(row.original.distance, { one: '# link', other: '# links' })}</span>,
    },
    {
      id: 'path',
      header: t`Through`,
      accessorFn: (row) => row.trail,
      size: 180,
      enableSorting: false,
      cell: ({ row }): ReactElement => (row.original.distance === 1
        ? <span className="text-default-secondary">{t`Direct`}</span>
        : (
          // Right to left, so a long chain is cut at its start and keeps the end nearest the asset hit.
          <span title={row.original.trail} dir="rtl" className="block max-w-[380px] truncate text-left text-default-secondary">
            <bdi dir="ltr">{row.original.trail}</bdi>
          </span>
        )),
    },
    {
      id: 'weakest',
      header: t`Weakest link`,
      accessorFn: (row) => STRENGTH_ORDER[row.strength],
      size: 110,
      cell: ({ row }): ReactElement => {
        const { strength } = row.original;
        if (strength !== NOT_QUALIFIED) {
          return <span>{getLinkStrengthLabel(strength)}</span>;
        }
        const roles = directRoles?.get(row.original.assetId) ?? [];
        return (
          <span className="flex flex-col" title={t`A supporting asset's link has a role, not a strength`}>
            <span>{t`Not qualified`}</span>
            {roles.length > 0 && <span className="txt-sub-content text-default-secondary">{formatList(roles.map(getLinkRoleLabel))}</span>}
          </span>
        );
      },
    },
  ];

  return (
    <>
      <SectionCard title={title}>
        <div className="flex flex-col gap-4">
          <p className="txt-sub-content text-default-secondary">
            {plural(allRows.length, {
              one: '# primary asset depends on this one, directly or through others.',
              other: '# primary assets depend on this one, directly or through others.',
            })}
          </p>
          {loops.length > 0 && (
            <DependencyLoops loops={loops} nameOf={nameOf} links={chain.links} directIds={directPrimaryAssetIds} organizationId={organizationId} />
          )}
          {allRows.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="txt-sub-content text-default-secondary"><Trans>Weakest link</Trans></span>
              <div role="group" aria-label={t`Show the primary assets reached through each weakest link`} className="flex flex-wrap items-center gap-2">
                {PRIMARY_TO_PRIMARY_LINK_STRENGTHS.map((strength) => (
                  <StrengthChip
                    key={strength}
                    strength={strength}
                    count={allRows.filter((row) => row.strength === strength).length}
                    shown={shown.includes(strength)}
                    onToggle={() => toggle(strength)}
                  />
                ))}
                {notQualifiedCount > 0 && (
                  <button type="button" aria-pressed={shown.includes(NOT_QUALIFIED)} onClick={() => toggle(NOT_QUALIFIED)} className={chipClassName(shown.includes(NOT_QUALIFIED))}>
                    <span className={shown.includes(NOT_QUALIFIED) ? undefined : 'line-through'}><Trans>Not qualified</Trans></span>
                    <span className="tabular-nums text-default-secondary">{notQualifiedCount}</span>
                  </button>
                )}
              </div>
              {hiddenCount > 0 && (
                <span className="txt-sub-content text-default-secondary">
                  {plural(hiddenCount, { one: '# hidden by this filter', other: '# hidden by this filter' })}
                </span>
              )}
            </div>
          )}
          {rows.length > 0 && (
            <DataTable
              i18nKey={getDataTableI18nKey()}
              data={rows}
              columns={withTextAwareSorting(columns)}
              tableOptions={{ getSortedRowModel: getSortedRowModel(), getPaginationRowModel: getPaginationRowModel() }}
              onClickRow={({ original }) => {
                void navigate({
                  to: '/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId/dependencies',
                  params: { tenantId, organizationId, primaryAssetId: original.assetId },
                });
              }}
            />
          )}
        </div>
      </SectionCard>
      <SectionCard title={requirementsTitle}>
        <RequirementsAtStakeList entries={atStake} nameOf={nameOf} brokenBy={chain.brokenBy} organizationId={organizationId} hits={walk} />
      </SectionCard>
    </>
  );
};
