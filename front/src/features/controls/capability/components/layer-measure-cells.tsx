import { plural, t } from '@lingui/core/macro';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent } from 'react';
import type { ControlLayer } from '../hooks/use-control-layers';
import { formatNumber } from '../../../../utils/format-number';

export type LayerTests = NonNullable<ControlLayer['tests']>;

/** "8/16": a count of the assets in scope. */
export const ofInScopeText = (count: number, inScope: number): string => {
  const shown = formatNumber(count);
  const total = formatNumber(inScope);
  return t`${shown}/${total}`;
};

/**
 * A count of the layer's assets that passed or failed, opening the control's findings narrowed to the
 * layer and that result; plain where there is nothing to open.
 */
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
  return (
    <Link
      from="/$tenantId/{-$organizationId}/controls/$controlId"
      to="/$tenantId/{-$organizationId}/controls/$controlId/findings"
      params={{ controlId }}
      search={{ countsAgainst: layerId, state: result === 'passed' ? 'passed' : 'applicable' }}
      className="tabular-nums text-filigran-brand-primary underline-offset-4 hover:underline"
      aria-label={result === 'passed'
        ? plural(count, { one: `The finding of the asset that passed ${layerExternalId}`, other: `The findings of the # assets that passed ${layerExternalId}` })
        : plural(count, { one: `The finding of the asset that failed ${layerExternalId}`, other: `The findings of the # assets that failed ${layerExternalId}` })}
      onClick={(event) => event.stopPropagation()}
    >
      {text}
    </Link>
  );
};
