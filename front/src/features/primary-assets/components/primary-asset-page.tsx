import { SECURITY_NEED_CRITERIA } from '@app/module/client';
import type { SecurityNeedLevel } from '@app/module/client';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { Button, Icon } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent } from 'react';
import { useRef, useState } from 'react';
import type { PrimaryAssetFormPart } from './primary-asset-form-fields';
import { CardField, InfoField, SectionCard } from '../../../components/shared';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { PrimaryAssetDependenciesCard } from '../../asset-dependencies/components/primary-asset-dependencies-card';
import { formatDuration, securityCriterionLabel } from '../primary-asset-fields-labels';
import { overallSecurityNeed } from '../primary-asset-fields-utils';
import { PrimaryAssetHero } from './primary-asset-hero';
import { PrimaryAssetUpdateSheet } from './primary-asset-update-sheet';
import { SecurityNeedChip } from './security-need-chip';
import { SensitivityLifetimeValue } from './sensitivity-lifetime-value';

type PageAsset = NonNullable<inferRouterOutputs<TRPCRouter>['primaryAssets']['getPrimaryAsset']>;

const LevelValue: FunctionComponent<{ level: SecurityNeedLevel | null }> = ({ level }) => (
  level === null
    ? <p className="text-default-secondary">{t`Not set`}</p>
    : <SecurityNeedChip level={level} />
);

const DurationValue: FunctionComponent<{ minutes: number | null }> = ({ minutes }) => (
  minutes === null
    ? <p className="text-default-secondary">{t`Not set`}</p>
    : <p>{formatDuration(minutes)}</p>
);

const EditCardButton: FunctionComponent<{ onClick: () => void }> = ({ onClick }) => (
  <Button priority="tertiary" size="sm" startIcon={<Icon name="pencil" size={16} />} onClick={onClick}>
    <Trans>Edit</Trans>
  </Button>
);

export const PrimaryAssetPage: FunctionComponent<{ primaryAsset: PageAsset }> = ({ primaryAsset }) => {
  const trpc = useTRPC();
  const [editedPart, setEditedPart] = useState<PrimaryAssetFormPart | null>(null);
  const dependenciesRef = useRef<HTMLDivElement>(null);
  const { data: links } = useQuery(trpc.assetDependencies.getSupportToPrimaryLinksByPrimaryAssetId.queryOptions({ primaryAssetId: primaryAsset.id }));
  const supportingAssetCount = links === undefined ? null : new Set(links.map((link) => link.supportingAssetId)).size;
  const overall = overallSecurityNeed(primaryAsset);

  return (
    <div className="flex flex-col gap-6">
      <PrimaryAssetHero
        name={primaryAsset.name}
        reference={primaryAsset.reference}
        businessResources={primaryAsset.businessValueCategories}
        overallSecurityNeed={overall}
        mtpdMinutes={primaryAsset.mtpdMinutes}
        supportingAssetCount={supportingAssetCount}
        onShowDependencies={() => dependenciesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
      />

      <SectionCard title={t`Asset details`} headerAction={<EditCardButton onClick={() => setEditedPart('details')} />}>
        <div className="grid grid-cols-3 gap-4">
          <InfoField title={t`Reference`} value={primaryAsset.reference} />
          <InfoField title={t`Business function`} value={primaryAsset.businessFunction} />
          <InfoField title={t`Owner`} value={primaryAsset.owner?.name} />
        </div>
        <CardField title={t`Description`}>
          <p className="whitespace-pre-wrap break-words">{primaryAsset.description ?? <EmptyValue />}</p>
        </CardField>
      </SectionCard>

      <div className="grid grid-cols-2 items-start gap-6">
        <SectionCard title={t`Security needs`} headerAction={<EditCardButton onClick={() => setEditedPart('securityNeeds')} />}>
          <CardField title={t`Overall level`}>
            <LevelValue level={overall} />
          </CardField>
          <div className="grid grid-cols-4 gap-4">
            {SECURITY_NEED_CRITERIA.map((criterion) => (
              <CardField key={criterion} title={securityCriterionLabel(criterion)}>
                <LevelValue level={primaryAsset[criterion]} />
              </CardField>
            ))}
          </div>
          <CardField title={t`Sensitivity lifetime`}>
            <SensitivityLifetimeValue years={primaryAsset.sensitivityLifetimeYears} />
          </CardField>
        </SectionCard>
        <SectionCard title={t`Recovery objectives`} headerAction={<EditCardButton onClick={() => setEditedPart('recoveryObjectives')} />}>
          <div className="grid grid-cols-3 gap-4">
            <CardField title={t`RTO`}><DurationValue minutes={primaryAsset.rtoMinutes} /></CardField>
            <CardField title={t`RPO`}><DurationValue minutes={primaryAsset.rpoMinutes} /></CardField>
            <CardField title={t`MTPD`}><DurationValue minutes={primaryAsset.mtpdMinutes} /></CardField>
          </div>
        </SectionCard>
      </div>

      <div ref={dependenciesRef} className="scroll-mt-6">
        <PrimaryAssetDependenciesCard primaryAssetId={primaryAsset.id} primaryAssetName={primaryAsset.name} />
      </div>

      {editedPart !== null && (
        <PrimaryAssetUpdateSheet primaryAssetId={primaryAsset.id} part={editedPart} open onClose={() => setEditedPart(null)} />
      )}
    </div>
  );
};
