import { t } from '@lingui/core/macro';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent } from 'react';
import type { ControlLayer } from '../hooks/use-control-layers';
import { TooltipHint } from '../../../../components/shared/tooltip-hint';
import { formatNumber } from '../../../../utils/format-number';

export type LayerTests = NonNullable<ControlLayer['tests']>;

export const ofInScopeText = (count: number, inScope: number): string => {
  const shown = formatNumber(count);
  const total = formatNumber(inScope);
  return t`${shown}/${total}`;
};

export const LayerResultCount: FunctionComponent<{
  controlId: string,
  layerId: string,
  layerExternalId: string,
  tests: LayerTests,
  result: 'passed' | 'failed',
}> = ({ controlId, layerId, layerExternalId, tests, result }) => {
  const count = result === 'passed' ? tests.passed : tests.failed;
  const text = ofInScopeText(count, tests.inScope);
  if (count === 0) {
    return <span className="tabular-nums">{text}</span>;
  }
  // The count is of assets, the list it opens of findings: an asset can carry several, a failed one passing findings too.
  const opens = result === 'passed' ? t`Open the passed findings of ${layerExternalId}` : t`Open the failing findings of ${layerExternalId}`;
  return (
    <TooltipHint hint={opens}>
      <Link
        from="/$tenantId/{-$organizationId}/controls/$controlId"
        to="/$tenantId/{-$organizationId}/controls/$controlId/findings"
        params={{ controlId }}
        search={{ countsAgainst: layerId, state: result === 'passed' ? 'passed' : 'applicable' }}
        className="tabular-nums text-filigran-brand-primary underline-offset-4 hover:underline"
        aria-label={opens}
        onClick={(event) => event.stopPropagation()}
      >
        {text}
      </Link>
    </TooltipHint>
  );
};
