import { Text } from '@filigran/design-system';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent } from 'react';
import type { StrengthRung } from '@app/module/client';
import type { MeasuredLevers } from './measured-control-levers';
import type { WhatIfEntry } from '../scenario-control-rows-utils';
import { CardField, InfoField, MetricInfo, SectionCard } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { formatNumber } from '../../../utils/format-number';
import { NamedRungScale } from '../../controls/capability/ui/named-rung-scale';
import { strengthLabel } from '../../controls/capability/ui/strength-label';
import { namedRungsOf } from '../../controls/capability/utils/named-rungs-utils';
import { assetsToCompleteCount, coveragePercent } from '../measured-controls-utils';
import { MeasuredCarriersTable } from './measured-carriers-table';
import { MeasuredControlLevers } from './measured-control-levers';

type MeasuredControl = inferRouterOutputs<TRPCRouter>['crqIndicators']['getScenarioMeasuredControls'][number];

/** The rung one passing asset proves, as the coverage service reads it. */
const PROVEN_BY_A_PASS: StrengthRung = 'L1';

interface MeasuredControlCardProps {
  control: MeasuredControl,
  levers?: MeasuredLevers,
  steps?: ReadonlyArray<WhatIfEntry>,
}

export const MeasuredControlCard: FunctionComponent<MeasuredControlCardProps> = ({ control, levers, steps }) => {
  const absent = control.assets === 0;
  const toComplete = assetsToCompleteCount(control);
  const percent = coveragePercent(control.coverage);
  const named = namedRungsOf({ parentId: control.parentId, rungs: control.rungLabels });
  const strength = strengthLabel(control.strengthRung, named);
  const assets = formatNumber(control.assets);
  const passed = formatNumber(control.passed);
  const untested = formatNumber(control.untested);
  const declared = coveragePercent(control.declaredCoverage);
  const reach = coveragePercent(control.reach);
  const beyondReach = 100 - reach;
  const tested = formatNumber(control.passed + control.failed);
  const declaredStrength = strengthLabel(control.declaredStrengthRung, named);
  const proven = strengthLabel(PROVEN_BY_A_PASS, named);
  const capped = control.cappedByControl;
  const layerDeclared = capped === null ? declared : coveragePercent(capped.layerCoverage);
  const parentControl = capped?.capabilityExternalId ?? '';
  const declaredLine = capped === null
    ? t`Declared: ${declaredStrength}, ${declared}% coverage.`
    : t`Declared: ${declaredStrength}, ${layerDeclared}% coverage, counted at ${declared}%: a layer counts at most at the coverage of its control, ${parentControl}.`;
  const measuredLine = control.passed + control.failed === 0
    ? t`No asset carrying the data has been tested yet, so the declared level and coverage count for every one of them.`
    : control.passed === 0
      ? t`Measured: none of the ${tested} tested assets negotiates a hybrid post-quantum key exchange. The declared level and coverage count only for the untested assets (${untested}).`
      : t`Measured: ${passed} of ${tested} tested assets negotiate a hybrid post-quantum key exchange, so the tests confirm at least ${proven} on those. The declared level and coverage count for the untested assets (${untested}) and for the part of a passed asset its test does not reach.`;
  const declaredVersusMeasured = `${declaredLine} ${measuredLine}`;
  const { name } = control;
  return (
    <SectionCard
      title={(
        <span className="flex items-center gap-1.5">
          {t`${name}, measured on this scenario's data`}
          <MetricInfo
            title={t`Measured coverage`}
            what={t`The share of the supporting assets transmitting or storing this scenario's data that the control protects.`}
            how={t`An asset whose latest OpenAEV check passed counts as protected on the share of it the check reaches, and at the declared coverage on the rest. One whose check failed counts as not protected. An asset no check reached, or whose result is older than the validity of a test result, counts at the declared coverage, and as not protected when none is declared. What no test proves is drawn world by world at the declared coverage, so the range of the scenario's figures widens when fewer assets are tested.`}
            caveat={t`A passing check proves at least the first rung above absent, so the strength reads that rung when one asset passes.`}
          />
        </span>
      )}
      contentClassName="flex flex-col gap-4"
    >
      {absent
        ? (
          <Text variant="content-compact" className="text-default-secondary">
            <Trans>No supporting asset transmits or stores this scenario's data, so the control reads as absent. Link the assets carrying it to its primary assets to measure the control.</Trans>
          </Text>
        )
        : (
          <div className="grid grid-cols-5 gap-4">
            <CardField title={t`Coverage`}>
              <Text as="span" variant="content-compact-bold" className="tabular-nums">{t`${percent}%`}</Text>
            </CardField>
            <InfoField title={t`Strength`} value={strength} />
            <InfoField title={t({ message: 'Passed', context: 'assets whose post-quantum TLS check passed' })} value={formatNumber(control.passed)} />
            <InfoField title={t({ message: 'Failed', context: 'assets whose post-quantum TLS check failed' })} value={formatNumber(control.failed)} />
            <InfoField title={t`Untested`} value={formatNumber(control.untested)} />
            <Text variant="content-compact" className="col-span-5 text-default-secondary">
              <Trans>Out of {assets} supporting assets transmitting or storing the data. The coverage counts a passed asset at the {reach}% its test reaches plus the declared coverage on the other {beyondReach}%, a failed one as not protected, and an untested one at the declared coverage: {passed} passed at {reach}% + {beyondReach}% x {declared}%, and {declared}% declared on {untested} untested, over {assets}, is {percent}%.</Trans>
            </Text>
            <Text variant="content-compact" className="col-span-5">{declaredVersusMeasured}</Text>
            <div className="col-span-5">
              <NamedRungScale named={named} declared={control.declaredStrengthRung} />
            </div>
          </div>
        )}
      {!absent && <MeasuredCarriersTable carriers={control.carriers} declaredCoverage={control.declaredCoverage} reach={control.reach} />}
      {!absent && levers !== undefined && (
        <MeasuredControlLevers
          levers={levers}
          ownFailed={control.failed - control.failingEndpoints}
          thirdPartyFailed={control.failingEndpoints}
          strengthRung={control.strengthRung}
          steps={steps ?? []}
        />
      )}
      {toComplete > 0 && (
        <Text variant="content-compact" className="text-default-secondary">
          {plural(toComplete, {
            one: "# asset may carry this scenario's data without counting in its coverage.",
            other: "# assets may carry this scenario's data without counting in its coverage.",
          })}
          {' '}
          {/* A layer's page redirects to its control's overview, whose Assets tab lists the layer's assets. */}
          <Link
            to="/$tenantId/{-$organizationId}/controls/$controlId/assets"
            params={(prev) => ({ tenantId: prev.tenantId!, organizationId: prev.organizationId, controlId: control.parentId ?? control.capabilityId })}
            search={{ verdict: 'to_complete' }}
            className="text-filigran-brand-primary hover:underline focus-visible:underline"
          >
            <Trans>Complete them on the control's Assets tab</Trans>
          </Link>
        </Text>
      )}
    </SectionCard>
  );
};

/** The controls a harvest now, decrypt later scenario measures on its own assets, nothing for another outcome. */
export const MeasuredControlsCard: FunctionComponent<{ riskScenarioId: string }> = ({ riskScenarioId }) => {
  const trpc = useTRPC();
  const { data } = useQuery(trpc.crqIndicators.getScenarioMeasuredControls.queryOptions({ riskScenarioId }));
  const { data: levers } = useQuery(trpc.crqIndicators.getScenarioMeasuredLevers.queryOptions({ riskScenarioId }));
  const { data: whatIf } = useQuery(trpc.crqIndicators.getWhatIfResults.queryOptions({ riskScenarioId }));
  return (data ?? []).map((control) => (
    <MeasuredControlCard
      key={control.capabilityId}
      control={control}
      levers={levers?.find((entry) => entry.controlId === control.capabilityId)}
      steps={(whatIf ?? []).filter((entry) => entry.controlId === control.capabilityId)}
    />
  ));
};
