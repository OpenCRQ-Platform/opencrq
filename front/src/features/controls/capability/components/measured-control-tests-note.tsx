import { Text } from '@filigran/design-system';
import { plural } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import type { NamedRungs } from '../utils/named-rungs-utils';
import { useTRPC } from '../../../../lib';
import { formatNumber } from '../../../../utils/format-number';
import { strengthLabel } from '../ui/strength-label';

/**
 * What the check measuring a control found on the tenant's assets, beside the level declared for it,
 * and which assets the declaration still counts for. Nothing for a control no check measures.
 */
export const MeasuredControlTestsNote: FunctionComponent<{ controlExternalId: string, named: NamedRungs | null }> = ({ controlExternalId, named }) => {
  const trpc = useTRPC();
  const { data: tests } = useQuery(trpc.crqIndicators.getMeasuredControlTests.queryOptions({ capabilityExternalId: controlExternalId }));
  if (!tests) {
    return null;
  }
  const tested = formatNumber(tests.tested);
  const passed = formatNumber(tests.passed);
  const proven = strengthLabel(tests.provenStrengthRung, named);
  const reach = Math.round(tests.reach * 100);
  const measured = tests.tested === 0
    ? <Trans>No OpenAEV test has reached one of your assets yet.</Trans>
    : tests.passed === 0
      ? plural(tests.tested, {
        one: 'Measured: the one tested asset does not negotiate a hybrid post-quantum key exchange.',
        other: 'Measured: none of the # tested assets negotiates a hybrid post-quantum key exchange.',
      })
      : <Trans>Measured: {passed} of {tested} tested assets negotiate a hybrid post-quantum key exchange, so the tests confirm at least {proven} on those.</Trans>;
  return (
    <div className="flex flex-col gap-1 rounded border border-elevation-subtle p-3">
      <Text variant="content-compact">{measured}</Text>
      <Text variant="content-compact" className="text-default-secondary">
        <Trans>A passed asset counts as protected on the {reach}% its test reaches, a failed one as not protected. The declared strength and coverage count for the rest of a passed asset, and for the assets no test reached or whose result is older than the validity of a test result.</Trans>
      </Text>
    </div>
  );
};
