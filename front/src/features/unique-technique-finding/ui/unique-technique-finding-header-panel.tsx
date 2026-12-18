import { HeroStat, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import type { ExpectationType } from '@app/module/client';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent } from 'react';
import type { UniqueTechniqueFindingReading } from '../unique-technique-reading-utils';
import { EntityHero, isOpenableCount, KpiTile, TooltipHint, TooltipHintProvider } from '../../../components/shared';
import { SourceStack } from '../../integrations/components/source-stack';
import { formatNumber } from '../../../utils/format-number';
import { countedControlOf } from '../../finding-detail/expectation-reading-utils';
import { EstateReadingInfo } from '../../finding-detail/ui/estate-reading-hint';
import { estateReadingLabel, missingExpectationLabel } from '../../finding-detail/expectation-vocabulary';
import { uniqueFindingTypeOverline } from '../../finding-detail/finding-type-vocabulary';
import { currentEstateExpectationOf } from '../unique-technique-reading-utils';

const UNIQUE_TECHNIQUE_FINDING_ROUTE = '/$tenantId/{-$organizationId}/findings/attack_simulation/$externalId/$expectationType';

const CountsAgainstStat: FunctionComponent<{ tenantId: string, reading: UniqueTechniqueFindingReading }> = ({ tenantId, reading }) => {
  const control = countedControlOf(reading.controls);
  if (control === null) {
    return <HeroStat icon="shield" value={t`Nothing`} label={t`Counts against`} />;
  }
  return (
    <HeroStat
      asChild
      icon="shield"
      value={(
        <span>
          <span className="font-content-code">{control.externalId}</span>
          {' '}
          {control.name}
        </span>
      )}
      label={t`Counts against`}
    >
      <Link to="/$tenantId/{-$organizationId}/controls/$controlId" params={{ tenantId, controlId: control.capabilityId }} />
    </HeroStat>
  );
};

interface UniqueTechniqueFindingHeaderPanelProps {
  tenantId: string,
  externalId: string,
  name: string,
  expectationType: ExpectationType,
  affectedAssetCount: number,
  sources: Array<string>,
  /** Undefined while it loads, which leaves out the readings it carries. */
  reading: UniqueTechniqueFindingReading | null | undefined,
}

/** Technique findings carry no score, hence no score tile: the control they count against carries the risk. */
export const UniqueTechniqueFindingHeaderPanel: FunctionComponent<UniqueTechniqueFindingHeaderPanelProps> = ({
  tenantId,
  externalId,
  name,
  expectationType,
  affectedAssetCount,
  sources,
  reading,
}) => {
  const affectedAssetsLabel = plural(affectedAssetCount, { one: 'Affected asset', other: 'Affected assets' });
  const subtitle = missingExpectationLabel(expectationType, affectedAssetCount);
  const current = reading == null ? null : currentEstateExpectationOf(reading);

  return (
    <EntityHero
      kindIcon="radar"
      overline={uniqueFindingTypeOverline('attack_simulation')}
      title={(
        <span>
          <span className="font-content-code">{externalId}</span>
          {' '}
          {name}
        </span>
      )}
      subtitle={(
        <TooltipHintProvider>
          <TooltipHint hint={subtitle}>
            <Text as="span" variant="content-base" className="truncate text-default-secondary">{subtitle}</Text>
          </TooltipHint>
        </TooltipHintProvider>
      )}
    >
      {isOpenableCount(affectedAssetCount)
        ? (
          <HeroStat asChild icon="layers" value={formatNumber(affectedAssetCount)} label={affectedAssetsLabel}>
            <Link from={UNIQUE_TECHNIQUE_FINDING_ROUTE} to="assets" />
          </HeroStat>
        )
        : <HeroStat icon="layers" value={formatNumber(affectedAssetCount)} label={affectedAssetsLabel} />}
      {reading != null && (
        <KpiTile
          icon="circle-check"
          value={estateReadingLabel(expectationType, current?.estate ?? null)}
          caption={t`On the tested estate`}
          captionAdornment={<EstateReadingInfo />}
        />
      )}
      {reading != null && <CountsAgainstStat tenantId={tenantId} reading={reading} />}
      <HeroStat asChild icon="sparkles" value={<span className="font-content-code">{externalId}</span>} label={t`MITRE ATT&CK`}>
        <Link
          to="/$tenantId/{-$organizationId}/settings/taxonomies/mitre-attack/techniques/$techniqueExternalId"
          params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', techniqueExternalId: externalId })}
        />
      </HeroStat>
      <KpiTile
        isLast
        mark={<SourceStack sources={sources} />}
        caption={plural(sources.length, { one: '# source', other: '# sources' })}
      />
    </EntityHero>
  );
};
