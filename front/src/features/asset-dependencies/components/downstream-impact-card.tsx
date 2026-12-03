import { Chip, Spinner, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { compareText } from '@app/utils/text-fold';
import { useNavigate } from '@tanstack/react-router';
import type { SupportToPrimaryLinkRole } from '@app/module/client';
import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS } from '@app/module/client';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import type { ChainStrength, FlaggedHit } from '../downstream-impact-utils';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import { MultiSelectField, SectionCard, TooltipHint, TooltipHintProvider } from '../../../components/shared';
import { CutText } from '../../../components/ui/cut-text';
import { EmptyValue } from '../../../components/ui/empty-value';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { useTenant } from '../../../providers/tenant-provider';
import { chainStrength, compareHits, downstreamImpact, flagLoops, NOT_QUALIFIED, pathLabel, requirementsAtStakeThrough } from '../downstream-impact-utils';
import { getLinkStrengthLabel } from '../link-strength-labels';
import { getLinkRoleLabel } from '../link-role-labels';
import { formatList } from '../../../utils/format-list';
import { requirementsAtStake } from '../primary-asset-graph-utils';
import { usePrimaryAssetChain } from '../use-primary-asset-chain';
import { chipClassName, StrengthChip } from './primary-asset-graph-card';
import { DependencyLoops, isLoop } from './dependency-loops';
import { LinksFrame } from './links-frame';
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
  /**
   * The hits alone, for a page section that titles them: no loop, which is a modelling concern, and
   * no requirements, which the page lists on their own.
   */
  bare?: boolean,
}

type HitRow = FlaggedHit & { id: string, name: string, trail: string, strength: ChainStrength };

/**
 * Most of what a minor or unknown link carries is noise for "what stops", so the card opens on the two
 * others, and on what a supporting asset supports directly.
 */
const SHOWN_BY_DEFAULT: Array<ChainStrength> = ['critical', 'important', NOT_QUALIFIED];
const CHIP_ORDER: Array<ChainStrength> = [...PRIMARY_TO_PRIMARY_LINK_STRENGTHS, NOT_QUALIFIED];

/** Answers "if this asset stops, what is hit": the primary assets depending on it at any distance, and the requirements on them. */
export const DownstreamImpactCard: FunctionComponent<DownstreamImpactCardProps> = ({ assetId, organizationId, directPrimaryAssetIds, directRoles, title: givenTitle, requirementsTitle: givenRequirementsTitle, bare }) => {
  const navigate = useNavigate();
  const { tenantId } = useTenant();
  const chain = usePrimaryAssetChain(organizationId);
  const [shown, setShown] = useState<ReadonlyArray<ChainStrength>>(SHOWN_BY_DEFAULT);
  const title = givenTitle ?? t`If this asset stops`;
  const requirementsTitle = givenRequirementsTitle ?? t`Requirements at stake`;

  if (chain === null) {
    return (
      <LinksFrame bare={bare === true} title={title}>
        <div className="flex justify-center p-6"><Spinner /></div>
      </LinksFrame>
    );
  }

  const names = new Map(chain.assets.map((asset) => [asset.id, asset.name]));
  const nameOf = (id: string): string => names.get(id) ?? '';
  const walk = downstreamImpact(chain.links, assetId, directPrimaryAssetIds);
  const hits = flagLoops(chain.links, walk, assetId, directPrimaryAssetIds);
  const loops = bare === true ? [] : hits.filter(isLoop);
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
  const strengthOptions = CHIP_ORDER
    .filter((strength) => strength !== NOT_QUALIFIED || notQualifiedCount > 0)
    .map((strength) => {
      const label = strength === NOT_QUALIFIED ? t`Not qualified` : getLinkStrengthLabel(strength);
      const count = allRows.filter((row) => row.strength === strength).length;
      return { value: strength, label: t`${label} · ${count}` };
    });
  const strengthFilter = (
    <div className="w-72">
      <MultiSelectField
        hideLabel
        maxVisibleChips={2}
        label={t`Weakest link`}
        placeholder={t`Weakest link`}
        options={strengthOptions}
        value={[...shown]}
        onChange={(values) => setShown(CHIP_ORDER.filter((strength) => values.includes(strength)))}
      />
    </div>
  );
  const roleTexts = (row: HitRow): string => formatList((directRoles?.get(row.assetId) ?? []).map(getLinkRoleLabel));
  const atStake = directPrimaryAssetIds === undefined
    ? requirementsAtStake(chain.model, assetId)
    : requirementsAtStakeThrough(chain.model, directPrimaryAssetIds);

  const columns: Array<ColumnDefWithOptionsHeader<HitRow, unknown>> = [
    {
      id: 'asset',
      header: t`Primary asset`,
      accessorFn: (row) => row.name,
      size: 280,
      cell: ({ row }): ReactElement => <CutText value={row.original.name} className="font-medium" />,
    },
    ...(bare === true ? [] : [{
      id: 'loop',
      header: t`Loop`,
      accessorFn: (row: HitRow) => (row.loopPath === null ? 1 : 0),
      size: 90,
      cell: ({ row }: { row: { original: HitRow } }): ReactElement => {
        const { loopPath } = row.original;
        if (loopPath === null) {
          return <EmptyValue />;
        }
        const through = loopPath.slice(1, -1).map(nameOf).join(' → ');
        const meaning = directPrimaryAssetIds === undefined
          ? t`Also upstream of this asset`
          : t`A primary asset it supports depends on it`;
        return (
          <TooltipHint hint={through === '' ? meaning : `${meaning}: ${through}`}>
            <span className="inline-flex"><Chip label={t`Loop`} severity="medium" /></span>
          </TooltipHint>
        );
      },
    }]),
    {
      id: 'distance',
      header: t`Distance`,
      accessorFn: (row) => row.distance,
      size: 90,
      cell: ({ row }): ReactElement => <span>{plural(row.original.distance, { one: '# link', other: '# links' })}</span>,
    },
    {
      id: 'path',
      header: t`Through`,
      accessorFn: (row) => row.trail,
      size: 240,
      enableSorting: false,
      cell: ({ row }): ReactElement => (row.original.distance === 1
        ? <span className="text-default-secondary">{t`Direct`}</span>
        : (
          // Right to left, so a long chain is cut at its start and keeps the end nearest the asset hit.
          <TooltipHint hint={row.original.trail}>
            <span dir="rtl" className="block min-w-0 truncate text-left text-default-secondary">
              <bdi dir="ltr">{row.original.trail}</bdi>
            </span>
          </TooltipHint>
        )),
    },
    {
      id: 'weakest',
      header: t`Weakest link`,
      accessorFn: (row) => STRENGTH_ORDER[row.strength],
      size: 120,
      cell: ({ row }): ReactElement => {
        const { strength } = row.original;
        if (strength !== NOT_QUALIFIED) {
          return <span>{getLinkStrengthLabel(strength)}</span>;
        }
        return (
          <TooltipHint hint={t`A supporting asset's link has a role, not a strength`}>
            <span>{t`Not qualified`}</span>
          </TooltipHint>
        );
      },
    },
    ...(directRoles === undefined
      ? []
      : [{
        id: 'role',
        header: t`Role`,
        accessorFn: (row: HitRow) => roleTexts(row),
        size: 160,
        cell: ({ row }: { row: { original: HitRow } }): ReactElement => (
          roleTexts(row.original) === '' ? <EmptyValue /> : <CutText value={roleTexts(row.original)} />
        ),
      }]),
  ];

  return (
    <>
      <LinksFrame bare={bare === true} title={title}>
        <div className="flex flex-col gap-4">
          <Text variant="content-compact" className="text-default-secondary">
            {plural(allRows.length, {
              one: '# primary asset depends on this one, directly or through others.',
              other: '# primary assets depend on this one, directly or through others.',
            })}
          </Text>
          {loops.length > 0 && (
            <DependencyLoops loops={loops} nameOf={nameOf} links={chain.links} directIds={directPrimaryAssetIds} organizationId={organizationId} />
          )}
          {allRows.length > 0 && bare !== true && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <Text as="span" variant="content-compact" className="text-default-secondary"><Trans>Weakest link</Trans></Text>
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
                  <Text as="button" variant="content-compact" type="button" aria-pressed={shown.includes(NOT_QUALIFIED)} onClick={() => toggle(NOT_QUALIFIED)} className={chipClassName(shown.includes(NOT_QUALIFIED))}>
                    <span className={shown.includes(NOT_QUALIFIED) ? undefined : 'line-through'}><Trans>Not qualified</Trans></span>
                    <span className="tabular-nums text-default-secondary">{notQualifiedCount}</span>
                  </Text>
                )}
              </div>
              {hiddenCount > 0 && (
                <Text as="span" variant="content-compact" className="text-default-secondary">
                  {plural(hiddenCount, { one: '# hidden by this filter', other: '# hidden by this filter' })}
                </Text>
              )}
            </div>
          )}
          {allRows.length > 0 && (
            <TooltipHintProvider>
              <DataPageLayout
                data={rows}
                columns={columns}
                storageKey="downstream-impact"
                fixedColumnWidths
                onClickRow={({ original }) => {
                  void navigate({
                    to: '/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId',
                    params: { tenantId, organizationId, primaryAssetId: original.assetId },
                  });
                }}
                search={{ placeholder: t`Search primary assets...`, texts: (row) => [row.name, row.trail, roleTexts(row)] }}
                leftHeaderContent={bare === true ? strengthFilter : undefined}
                callerFilters={bare === true ? { active: hiddenCount > 0, onClearAll: () => setShown(CHIP_ORDER) } : undefined}
              />
            </TooltipHintProvider>
          )}
        </div>
      </LinksFrame>
      {bare !== true && (
        <SectionCard title={requirementsTitle}>
          <RequirementsAtStakeList entries={atStake} nameOf={nameOf} brokenBy={chain.brokenBy} organizationId={organizationId} hits={walk} />
        </SectionCard>
      )}
    </>
  );
};
