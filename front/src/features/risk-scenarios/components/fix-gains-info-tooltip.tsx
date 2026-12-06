import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent } from 'react';
import { InfoTooltip } from '../../../components/shared';

export const FixGainsInfoTooltip: FunctionComponent = () => (
  <InfoTooltip label={t`How these gains are computed`} side="bottom">
    <span><Trans>A CVE's gain is the mean annual loss that fixing it on every asset carrying it removes, priced exactly on the run's own worlds, with its spread underneath.</Trans></span>
    <span><Trans>A misconfiguration's gain is what fixing every failing asset of that control removes, on your assets or on the endpoints of the third party who has to fix them.</Trans></span>
    <span><Trans>Gains do not add up: each one is a separate simulation, and two fixes closing the same path remove less together than the sum of their figures.</Trans></span>
  </InfoTooltip>
);
