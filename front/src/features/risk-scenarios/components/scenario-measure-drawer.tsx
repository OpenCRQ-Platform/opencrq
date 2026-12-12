import { Link, Text } from '@filigran/design-system';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link as RouterLink } from '@tanstack/react-router';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent } from 'react';
import type { MeasuredLevers } from './measured-control-levers';
import { CardField, ControlIdPill, DisplayDrawer } from '../../../components/shared';
import { formatNumber } from '../../../utils/format-number';
import { coverageLabel } from '../../controls/capability/ui/coverage-label';
import { strengthLabel } from '../../controls/capability/ui/strength-label';
import { namedRungsOf } from '../../controls/capability/utils/named-rungs-utils';
import { coveragePercent } from '../measured-controls-utils';
import { MeasuredCarriersTable } from './measured-carriers-table';
import { MeasuredControlLevers } from './measured-control-levers';

export type MeasuredControl = inferRouterOutputs<TRPCRouter>['crqIndicators']['getScenarioMeasuredControls'][number];

const Figure: FunctionComponent<{ title: string, value: string, caption?: string }> = ({ title, value, caption }) => (
  <CardField title={title}>
    <Text as="p" variant="title-md" className="tabular-nums">{value}</Text>
    {caption !== undefined && <Text as="p" variant="content-caption" className="text-default-secondary">{caption}</Text>}
  </CardField>
);

const AssetsToComplete: FunctionComponent<{ toComplete: MeasuredControl['assetsToComplete'] }> = ({ toComplete }) => {
  const toCompleteCount = toComplete.count;
  return toCompleteCount === 0
    ? null
    : (
      <Text variant="content-compact" className="text-default-secondary">
        {plural(toCompleteCount, {
          one: "# asset this control reaches misses a link, a role or an exposure to count in this scope's harvest scenarios.",
          other: "# assets this control reaches miss a link, a role or an exposure to count in this scope's harvest scenarios.",
        })}
        {' '}
        <Link asChild size="compact">
          <RouterLink
            to="/$tenantId/{-$organizationId}/controls/$controlId/assets"
            params={(prev) => ({ tenantId: prev.tenantId!, organizationId: toComplete.organizationId, controlId: toComplete.controlId })}
            search={{ verdict: 'to_complete' }}
          >
            <Trans>Complete them on the control's Assets tab</Trans>
          </RouterLink>
        </Link>
      </Text>
    );
};

interface ScenarioMeasureDrawerProps {
  control: MeasuredControl,
  levers: MeasuredLevers | undefined,
  onClose: () => void,
}

/**
 * The measure of a layer on one scenario: its figure counted on the assets carrying the scenario's
 * data, beside its declaration, the assets behind it with the finding deciding each, and the advice its
 * failing assets give.
 */
export const ScenarioMeasureDrawer: FunctionComponent<ScenarioMeasureDrawerProps> = ({ control, levers, onClose }) => {
  const named = namedRungsOf({ parentId: control.parentId, rungs: control.rungLabels });
  const absent = control.assets === 0;
  const toComplete = control.assetsToComplete;
  const assets = formatNumber(control.assets);
  const passed = formatNumber(control.passed);
  const untested = formatNumber(control.untested);
  const percent = coveragePercent(control.coverage);
  const p10 = coveragePercent(control.coverageP10);
  const p90 = coveragePercent(control.coverageP90);
  const declared = coveragePercent(control.declaredCoverage);
  const reach = coveragePercent(control.reach);
  const beyondReach = 100 - reach;
  const capped = control.cappedByControl;
  const parentControl = capped?.capabilityExternalId ?? '';
  const declaredLevel = strengthLabel(control.declaredStrengthRung, named);

  return (
    <DisplayDrawer
      open
      onClose={onClose}
      size="lg"
      title={control.name}
      overline={t`Measure on this scenario`}
      badge={<ControlIdPill externalId={control.capabilityExternalId} size="compact" />}
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <Text variant="content-compact" className="text-default-secondary">
            {plural(control.assets, {
              one: "Measured on the # supporting asset of a family the layer protects that transmits or stores this scenario's data.",
              other: "Measured on the # supporting assets of a family the layer protects that transmit or store this scenario's data.",
            })}
          </Text>
          <Link asChild size="compact">
            <RouterLink to="/$tenantId/{-$organizationId}/controls/$controlId" params={(prev) => ({ tenantId: prev.tenantId!, controlId: control.parentId ?? control.capabilityId })}>
              <Trans>Open the control</Trans>
            </RouterLink>
          </Link>
        </div>

        {absent
          ? (
            <>
              <Text variant="content-compact" className="text-default-secondary">
                <Trans>No supporting asset of a family the layer protects transmits or stores this scenario's data, so the layer reads as absent. Link the assets carrying it to its primary assets to measure the layer.</Trans>
              </Text>
              <AssetsToComplete toComplete={toComplete} />
            </>
          )
          : (
            <>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                <Figure title={t`Measured coverage`} value={t`${percent}%`} caption={t`p10 ${p10}% to p90 ${p90}%`} />
                <Figure
                  title={t`Declared coverage`}
                  value={coverageLabel(control.declaredCoverageBucket)}
                  caption={capped === null ? t`${declared}% of an asset` : t`Counted at ${declared}%, the coverage of ${parentControl}`}
                />
                <Figure
                  title={t`Level`}
                  value={strengthLabel(control.strengthRung, named)}
                  caption={control.strengthRung === control.declaredStrengthRung ? undefined : t`Declared: ${declaredLevel}`}
                />
                <Figure title={t({ message: 'Passed', context: 'assets whose post-quantum TLS check passed' })} value={passed} />
                <Figure title={t({ message: 'Failed', context: 'assets whose post-quantum TLS check failed' })} value={formatNumber(control.failed)} />
                <Figure title={t`Untested`} value={untested} />
              </div>
              <Text variant="content-compact" className="text-default-secondary">
                <Trans>The coverage counts a passed asset at the {reach}% its test reaches plus the declared coverage on the other {beyondReach}%, a failed one as not protected, and an untested one at the declared coverage: {passed} passed at {reach}% + {beyondReach}% x {declared}%, and {declared}% declared on {untested} untested, over {assets}, is {percent}%. What no test proves is drawn world by world at the declared coverage, hence the range.</Trans>
              </Text>

              <MeasuredCarriersTable carriers={control.carriers} declaredCoverage={control.declaredCoverage} reach={control.reach} />
              <AssetsToComplete toComplete={toComplete} />

              {levers !== undefined && (
                <MeasuredControlLevers levers={levers} ownFailed={control.failed - control.failingEndpoints} thirdPartyFailed={control.failingEndpoints} />
              )}
            </>
          )}

      </div>
    </DisplayDrawer>
  );
};
