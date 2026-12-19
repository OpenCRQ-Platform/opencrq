import { UNCLASSIFIED_ASSET_CATEGORY } from '@app/module/client';
import { t } from '@lingui/core/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { useTRPC } from '../../../lib';
import { stateDurationLabel } from '../../finding-score';
import { getFindingStateSince } from '../../supporting-assets/finding-dates-utils';
import { testTally } from '../three-blocks-utils';
import { DossierField } from './dossier-field';
import { FindingInstanceCard } from './finding-instance-card';
import { AttackWhatItIs } from './finding-what-it-is-cards';

interface AttackOverviewProps {
  evidenceId: string,
  tenantId: string,
}

export const AttackOverview: FunctionComponent<AttackOverviewProps> = ({ evidenceId, tenantId }) => {
  const trpc = useTRPC();
  const { data: finding } = useQuery(trpc.supportingAssets.getEvidenceDetail.queryOptions({ evidenceId }));
  const { data: observed } = useQuery(trpc.supportingAssets.listEvidenceObservations.queryOptions({ evidenceId }));

  if (!finding) {
    return null;
  }
  const latest = finding.history.at(-1) ?? null;
  const state = finding.currentState ?? 'applicable';
  const { prevented, total } = testTally(observed?.observations ?? []);

  return (
    <>
      <AttackWhatItIs tenantId={tenantId} cell={observed?.attackCell} />
      <FindingInstanceCard
        tenantId={tenantId}
        supportingAssetId={finding.supportingAssetId}
        assetName={{ name: finding.assetName, derivedName: finding.assetDerivedName }}
        assetCategoryId={finding.assetCategoryId ?? UNCLASSIFIED_ASSET_CATEGORY}
        software={[]}
        tags={finding.tags}
        firstSeen={finding.history.at(0)?.stateChangedAt ?? finding.createdAt}
        lastSeen={finding.evaluatedAt}
        state={state}
        stateOrigin={latest?.origin ?? null}
        dismissalType={latest?.dismissalType ?? null}
        dismissalReasonCode={latest?.dismissalReasonCode ?? null}
        stateDuration={stateDurationLabel(state, getFindingStateSince(finding.history), { kind: 'technique', latest })}
        kind="technique"
        test
        extra={observed === undefined || total === 0 ? undefined : (
          <DossierField label={t`Tests prevented`}>
            <span>{t`${prevented} of ${total}`}</span>
          </DossierField>
        )}
      />
    </>
  );
};
