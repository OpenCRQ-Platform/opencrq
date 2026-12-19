import { t } from '@lingui/core/macro';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import {
  AttackOverview,
  evidenceCheckRefOf,
  FindingDescriptionCard,
  FindingInstanceCard,
  FindingObserversCard,
  groupAttackRows,
  MisconfigurationOverview,
  VulnerabilityRecordCard,
} from '../../../../../../features/finding-detail';
import { findingObservationsListSearchSchema } from '../../../../../../features/finding-detail/finding-observations-list-search';
import { stateDurationLabel } from '../../../../../../features/finding-score';
import { useTRPC } from '../../../../../../lib';
import { Route as FindingRoute } from '../$evidenceId';

const CveOverview = (): ReactElement | null => {
  const trpc = useTRPC();
  const { evidenceId, tenantId } = Route.useParams();
  const { data: finding } = useQuery(trpc.supportingAssets.getEvidenceDetail.queryOptions({ evidenceId }));
  const { data: scored } = useQuery(trpc.findingScore.getFindingScoreBreakdown.queryOptions({ evidenceId }));
  const { data: cveInfo } = useQuery(trpc.cve.getInfo.queryOptions(
    { cveId: finding?.cveId ?? '' },
    { enabled: finding?.cveId != null },
  ));

  if (!finding || !scored) {
    return null;
  }

  return (
    <>
      <FindingDescriptionCard description={finding.cveDescription} descriptions={finding.descriptions} />
      {finding.cveId !== null && cveInfo !== undefined && cveInfo !== null && (
        <VulnerabilityRecordCard
          label={t`What it is`}
          cveId={finding.cveId}
          tenantId={tenantId}
          vulnerabilityLink="uniqueFinding"
          record={cveInfo}
          attack={{
            evidenceId,
            groups: scored.columns.techniques === null || scored.columns.techniques.rows.length === 0
              ? null
              : groupAttackRows(scored.columns.techniques.rows),
          }}
        />
      )}
      <FindingInstanceCard
        tenantId={tenantId}
        supportingAssetId={scored.supportingAssetId}
        assetName={{ name: scored.assetName, derivedName: scored.assetDerivedName }}
        assetCategoryId={scored.assetCategoryId}
        software={finding.software}
        tags={finding.tags}
        firstSeen={scored.firstSeenAt}
        lastSeen={scored.lastEvaluatedAt}
        state={scored.currentState}
        stateOrigin={finding.history.at(-1)?.origin ?? null}
        dismissalType={finding.history.at(-1)?.dismissalType ?? null}
        dismissalReasonCode={finding.history.at(-1)?.dismissalReasonCode ?? null}
        stateDuration={stateDurationLabel(scored.currentState, scored.currentStateSince, { kind: 'cve', latest: finding.history.at(-1) ?? null })}
      />
    </>
  );
};

/** What the finding is and where it stands on its asset, whatever its kind: the first two of the page's three blocks. */
const WhatAndWhere = (): ReactElement | null => {
  const trpc = useTRPC();
  const { evidenceId, tenantId } = Route.useParams();
  const { data: finding } = useQuery(trpc.supportingAssets.getEvidenceDetail.queryOptions({ evidenceId }));
  if (finding === undefined || finding === null) {
    return null;
  }
  const checkRef = evidenceCheckRefOf(finding);
  if (checkRef !== null) {
    return <MisconfigurationOverview evidenceId={evidenceId} tenantId={tenantId} checkRef={checkRef} />;
  }
  if (finding.cveId === null) {
    return <AttackOverview evidenceId={evidenceId} tenantId={tenantId} />;
  }
  return <CveOverview />;
};

const FindingOverviewTab = () => {
  const trpc = useTRPC();
  const { evidenceId, tenantId } = Route.useParams();
  const { observation } = Route.useSearch();
  const { crumb } = FindingRoute.useLoaderData();
  const navigate = useNavigate({ from: Route.fullPath });
  const { data: finding } = useQuery(trpc.supportingAssets.getEvidenceDetail.queryOptions({ evidenceId }));
  const { data: observed } = useQuery(trpc.supportingAssets.listEvidenceObservations.queryOptions({ evidenceId }));

  return (
    <div className="flex flex-col gap-5">
      <WhatAndWhere />
      <FindingObserversCard
        tenantId={tenantId}
        evidenceId={evidenceId}
        data={observed ?? undefined}
        handEntryPerson={finding?.userName ?? null}
        openObservationId={observation}
        // Opening takes a history entry, so Back closes the drawer.
        onOpenObservation={(next) => void navigate({ search: (previous) => ({ ...previous, observation: next }), replace: next === undefined })}
        findingTitle={crumb}
      />
    </div>
  );
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/$evidenceId/overview')({
  validateSearch: findingObservationsListSearchSchema,
  loader: () => ({ crumb: t`Overview` }),
  component: FindingOverviewTab,
});
