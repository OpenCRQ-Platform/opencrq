import { Text } from '@filigran/design-system';
import { i18n } from '@lingui/core';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { AssetCriticality, DerivedCriticality } from '@app/module/client';
import type { CriticalityDetailsView } from '../criticality-details-labels';
import { retainedCriticalityOfLevel } from '@app/module/client';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent, ReactNode } from 'react';
import { useTRPC } from '../../../lib';
import { cn } from '../../../utils';
import { assetNameText } from '../../../utils/asset-name-utils';
import { securityCriteriaOrder } from '../../asset-dependencies/link-roles-utils';
import { ExplanationDialogButton } from '../../finding-score/ui/score-explanation/explanation-dialog';
import { SecurityNeedChip } from '../../primary-assets/components/security-need-chip';
import { securityCriterionLabel } from '../../primary-assets/primary-asset-fields-labels';
import { declaredOriginLabel, derivedOriginLabel, derivedOriginsLabel, liftIdentityLabel, retainedOriginLabel } from '../criticality-details-labels';
import { AssetCriticalityChip } from './asset-chips';

export interface CriticalityDetailsSubject {
  id: string,
  name: string | null,
  derivedName: string | null,
}

/** One line of the details: every line shares the same three columns, so the levels and the sources align down the dialog. */
const DetailsRow: FunctionComponent<{ label: string, level: ReactNode, source: string, strong?: boolean, muted?: boolean, sourceTitle?: string }> = ({
  label, level, source, strong, muted, sourceTitle,
}) => (
  <div className="grid grid-cols-[8rem_7.5rem_minmax(0,1fr)] items-center gap-x-4 border-b border-elevation-subtle py-2">
    <Text as="span" variant={strong === true ? 'content-compact-medium' : 'content-compact'} className={strong === true ? undefined : 'text-default-secondary'}>{label}</Text>
    <span>{level}</span>
    <Text as="span" variant="content-compact" className={cn('block truncate', muted === true && 'text-default-secondary')} title={sourceTitle ?? source}>{source}</Text>
  </div>
);

const DetailsSection: FunctionComponent<{ title: string, empty: string, children: ReactNode }> = ({ title, empty, children }) => (
  <div className="flex flex-col">
    <Text as="h3" variant="content-caption" className="border-b border-elevation-subtle pb-1.5 pt-4 font-medium text-default-secondary">{title}</Text>
    {children ?? (
      <Text as="p" variant="content-compact" className="border-b border-elevation-subtle py-2 text-default-secondary">{empty}</Text>
    )}
  </div>
);

const BusinessContextRows: FunctionComponent<{ derived: DerivedCriticality }> = ({ derived }) => {
  const order = securityCriteriaOrder(i18n.locale);
  const criteria = [...derived.criteria].sort((a, b) => order.indexOf(a.criterion) - order.indexOf(b.criterion));
  if (criteria.length === 0) {
    return null;
  }
  return criteria.map((entry) => (
    <DetailsRow
      key={entry.criterion}
      label={securityCriterionLabel(entry.criterion)}
      level={<SecurityNeedChip level={entry.level} />}
      source={derivedOriginsLabel(entry.origins)}
      sourceTitle={entry.origins.map(derivedOriginLabel).join('\n')}
    />
  ));
};

const CriticalityDetailsContent: FunctionComponent<{ details: CriticalityDetailsView }> = ({ details }) => {
  const { retained, declared, businessContext, technicalRelations } = details;
  const technicalSource = technicalRelations === null ? '' : liftIdentityLabel(technicalRelations.identity);
  return (
    <div className="flex flex-col">
      <Text as="p" variant="content-compact" className="pb-3 text-default-secondary">
        <Trans>The finding scores use the retained criticality: the highest of the declared one and the ones derived from its business context and its technical relations.</Trans>
      </Text>
      <div className="grid grid-cols-[8rem_7.5rem_minmax(0,1fr)] gap-x-4 pb-1.5">
        <span />
        <Text as="span" variant="content-caption" className="text-default-secondary"><Trans>Level</Trans></Text>
        <Text as="span" variant="content-caption" className="text-default-secondary"><Trans>Source</Trans></Text>
      </div>
      <DetailsRow
        strong
        label={t`Retained`}
        level={<AssetCriticalityChip criticality={retained.criticality} />}
        source={retained.criticality === 'unknown' ? t`Nothing states it` : retainedOriginLabel(retained.origin)}
        muted={retained.criticality === 'unknown'}
      />
      <DetailsRow
        label={t`Declared`}
        level={<AssetCriticalityChip criticality={declared.criticality} />}
        source={declaredOriginLabel(declared.origin)}
        muted={declared.origin.kind === 'unknown'}
      />
      <DetailsSection title={t`Derived from its business context`} empty={t`No direct link to a primary asset with security needs.`}>
        {businessContext.criteria.length === 0 ? null : <BusinessContextRows derived={businessContext} />}
      </DetailsSection>
      <DetailsSection title={t`Derived from its technical relations`} empty={t`No identity is assigned to it.`}>
        {technicalRelations === null ? null : (
          <DetailsRow
            label={t`Assigned to`}
            level={<AssetCriticalityChip criticality={technicalRelations.criticality} />}
            source={technicalRelations.counted ? technicalSource : t`${technicalSource}, not counted: the criticality is set by hand`}
            muted={!technicalRelations.counted}
          />
        )}
      </DetailsSection>
    </div>
  );
};

const CriticalityDetailsBody: FunctionComponent<{ assetId: string }> = ({ assetId }) => {
  const trpc = useTRPC();
  const { data, isPending, isError } = useQuery(trpc.supportingAssets.getCriticalityDetails.queryOptions({ id: assetId }));
  if (isPending) {
    return <Text as="p" variant="content-compact" className="text-default-secondary"><Trans>Loading…</Trans></Text>;
  }
  if (isError) {
    return <Text as="p" variant="content-compact" className="text-default-secondary"><Trans>The criticality details could not be loaded.</Trans></Text>;
  }
  if (!data) {
    return <Text as="p" variant="content-compact" className="text-default-secondary"><Trans>This asset is no longer available.</Trans></Text>;
  }
  return <CriticalityDetailsContent details={data} />;
};

const CriticalityDetailsLinks: FunctionComponent<{ assetId: string }> = ({ assetId }) => (
  <span className="mr-auto flex items-center gap-4">
    <Link
      to="/$tenantId/{-$organizationId}/assets/$supportingAssetId/dependencies"
      params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', supportingAssetId: assetId })}
      className="text-filigran-brand-primary hover:underline"
    >
      <Text as="span" variant="content-compact"><Trans>Business dependencies</Trans></Text>
    </Link>
    <Link
      to="/$tenantId/{-$organizationId}/assets/$supportingAssetId/access-relations"
      params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', supportingAssetId: assetId })}
      className="text-filigran-brand-primary hover:underline"
    >
      <Text as="span" variant="content-compact"><Trans>Access relations</Trans></Text>
    </Link>
  </span>
);

/** The "i" beside an asset's criticality, wherever one is shown: it opens where that criticality comes from. */
export const CriticalityInfoButton: FunctionComponent<{ asset: CriticalityDetailsSubject, className?: string }> = ({ asset, className }) => {
  const name = assetNameText(asset, t`Unnamed asset`);
  return (
    <ExplanationDialogButton
      triggerLabel={t`Where the criticality of ${name} comes from`}
      title={t`Criticality`}
      description={name}
      footerAction={<CriticalityDetailsLinks assetId={asset.id} />}
      className={className}
    >
      <CriticalityDetailsBody assetId={asset.id} />
    </ExplanationDialogButton>
  );
};

/**
 * The criticality an asset reads as wherever one is shown, the one its findings are scored with,
 * with the "i" opening where it comes from.
 */
export const ShownCriticality: FunctionComponent<{ asset: CriticalityDetailsSubject, criticality: AssetCriticality, derived: Pick<DerivedCriticality, 'level'> }> = ({
  asset, criticality, derived,
}) => (
  <span className="inline-flex items-center gap-1.5">
    <AssetCriticalityChip criticality={retainedCriticalityOfLevel(criticality, derived.level).criticality} />
    <CriticalityInfoButton asset={asset} />
  </span>
);

/**
 * `ShownCriticality` on the asset's own page, marked Derived when its business context or its
 * technical relations raised it above the declared value: the page edits the declared value, so
 * the mark warns that the value shown is not the one typed.
 */
export const AssetPageCriticality: FunctionComponent<{ asset: CriticalityDetailsSubject, criticality: AssetCriticality, derived: Pick<DerivedCriticality, 'level'> }> = ({
  asset, criticality, derived,
}) => {
  const trpc = useTRPC();
  const { data } = useQuery(trpc.supportingAssets.getCriticalityDetails.queryOptions({ id: asset.id }));
  const fallback = retainedCriticalityOfLevel(criticality, derived.level);
  const retained = data?.retained.criticality ?? fallback.criticality;
  const marked = data ? data.retained.origin !== 'declared' : fallback.source === 'derived';
  return (
    <span className="inline-flex items-center gap-1.5">
      <AssetCriticalityChip criticality={retained} />
      {marked && (
        <Text as="span" variant="content-compact" className="text-default-secondary">
          {t({ message: 'Derived', context: 'a criticality derived from the asset\'s business context or technical relations' })}
        </Text>
      )}
      <CriticalityInfoButton asset={asset} />
    </span>
  );
};
