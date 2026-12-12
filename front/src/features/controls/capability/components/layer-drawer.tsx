import { measuredCheckOf } from '@app/module/client';
import { Button, Chip, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent, ReactNode } from 'react';
import type { CapabilityDetail } from '../types/capability';
import type { ControlLayer } from '../hooks/use-control-layers';
import type { LayerWarning } from '../utils/layer-utils';
import { CardField, ControlIdPill, DisplayDrawer } from '../../../../components/shared';
import { formatDate } from '../../../../utils/date-utils';
import { formatNumber } from '../../../../utils/format-number';
import { getAssetCategoryLabel } from '../../../../utils';
import { unusableDurationLabel } from '../ui/unusable-duration-label';
import { groupCrosswalkByFramework } from '../utils/crosswalk-frameworks';
import { namedRungsOf } from '../utils/named-rungs-utils';
import { namedRungScale, strengthLabel } from '../ui/strength-label';
import { LayerWarningText } from './layer-warning';

const testedOfInScope = ({ tested, inScope }: { tested: number, inScope: number }): string => {
  const testedCount = formatNumber(tested);
  const inScopeCount = formatNumber(inScope);
  return t`${testedCount} of ${inScopeCount}`;
};

const Block: FunctionComponent<{ title: string, children: ReactNode }> = ({ title, children }) => (
  <section className="flex flex-col gap-2">
    <Text as="h3" variant="title-xs">{title}</Text>
    {children}
  </section>
);

/**
 * What a layer holds, read-only: its level, effect, techniques, crosswalk and what OpenAEV measured.
 * The form setting its level is the row's Edit.
 */
export const LayerDrawer: FunctionComponent<{
  control: CapabilityDetail,
  layer: CapabilityDetail,
  tests: ControlLayer['tests'],
  warning: LayerWarning | null,
  onClose: () => void,
}> = ({ control, layer, tests, warning, onClose }) => {
  const named = namedRungsOf(layer);
  const scale = namedRungScale(named);
  const level = layer.assessment?.strengthRung ?? null;
  const declaredBy = layer.lastAssessedBy?.name ?? null;
  const declaredAt = layer.lastAssessedAt === null ? null : formatDate(layer.lastAssessedAt);
  const controlName = control.name;
  const crosswalk = groupCrosswalkByFramework(layer.crosswalk);
  const families = layer.protectedFamilies.map(getAssetCategoryLabel).join(', ');
  const reach = Math.round((tests?.reach ?? 0) * 100);

  return (
    <DisplayDrawer
      open
      onClose={onClose}
      size="lg"
      title={layer.name}
      overline={t`Layer of ${controlName}`}
      badge={<ControlIdPill externalId={layer.externalId} size="compact" />}
    >
      <div className="flex flex-col gap-6">
        {warning !== null && <LayerWarningText warning={warning} layerName={layer.name} controlName={control.name} elevation={1} />}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <CardField title={t`Level`}>
            <Text as="p" variant="content-base-medium">{level === null ? t`Not assessed` : strengthLabel(level, named)}</Text>
            {declaredAt !== null && (
              <Text as="p" variant="content-caption" className="text-default-secondary">
                {declaredBy === null ? t`Declared on ${declaredAt}` : t`Declared on ${declaredAt} by ${declaredBy}`}
              </Text>
            )}
          </CardField>
          <CardField title={t`Function`}>
            <Chip label={t`Protect`} />
          </CardField>
          <CardField title={t`Effect at this level`}>
            <Text as="p" variant="content-base-medium">{level === null || level === 'L0' ? t`None` : t`Keeps stolen data unreadable`}</Text>
            {level !== null && level !== 'L0' && (
              <Text as="p" variant="content-caption" className="text-default-secondary">
                {t`Against harvest now, decrypt later only: the data taken stays unreadable beyond the day a quantum computer can decrypt.`}
              </Text>
            )}
          </CardField>
        </div>

        {scale !== null && (
          <Block title={t`Levels`}>
            <ol className="flex flex-col gap-2">
              {scale.map(({ rung, name, meaning }) => (
                <li key={rung} className="flex flex-col gap-0.5 border-b border-elevation-subtle pb-2">
                  <span className="flex items-center gap-2">
                    <Text as="span" variant="content-compact-bold">{name}</Text>
                    {rung === level && <Chip severity="low" label={t`Current`} />}
                  </span>
                  <Text as="span" variant="content-compact" className="text-default-secondary">{meaning}</Text>
                </li>
              ))}
            </ol>
          </Block>
        )}

        <Block title={t`Techniques`}>
          {families !== '' && (
            <Text variant="content-compact" className="text-default-secondary">{t`On the asset families: ${families}.`}</Text>
          )}
          <ul className="flex flex-col gap-1">
            {layer.rendersUnusable.map((link) => (
              <li key={link.techniqueId} className="flex flex-wrap items-baseline justify-between gap-2">
                <span>
                  <Text as="span" variant="content-compact" className="font-mono text-default-secondary">{link.techniqueExternalId}</Text>
                  {' '}{link.techniqueName}
                </span>
                <Text as="span" variant="content-caption" className="text-default-secondary">{unusableDurationLabel(link.unusableDuration)}</Text>
              </li>
            ))}
          </ul>
        </Block>

        {crosswalk.length > 0 && (
          <Block title={t`Crosswalk to external frameworks`}>
            <div className="flex flex-col gap-3">
              {crosswalk.map((group) => (
                <div key={group.framework} className="flex flex-col gap-1.5">
                  <Text as="span" variant="content-compact" className="text-default-secondary">{group.label}</Text>
                  <div className="flex flex-wrap gap-1.5">
                    {group.externalIds.map((externalId) => <Chip key={externalId} className="font-mono" label={externalId} />)}
                  </div>
                </div>
              ))}
            </div>
          </Block>
        )}

        <Block title={t`OpenAEV measurement`}>
          {tests === null || tests === undefined
            ? <Text variant="content-compact" className="text-default-secondary"><Trans>No OpenAEV check measures this layer: its declared level and coverage count for every asset.</Trans></Text>
            : (
              <div className="flex flex-col gap-2">
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
                  <CardField title={t`Tested`}><Text as="p" variant="title-md" className="tabular-nums">{testedOfInScope(tests)}</Text></CardField>
                  <CardField title={t`Passed`}><Text as="p" variant="title-md" className="tabular-nums">{formatNumber(tests.passed)}</Text></CardField>
                  <CardField title={t`Failed`}><Text as="p" variant="title-md" className="tabular-nums">{formatNumber(tests.failed)}</Text></CardField>
                  <CardField title={t`Not tested`}><Text as="p" variant="title-md" className="tabular-nums">{formatNumber(tests.inScope - tests.tested)}</Text></CardField>
                  <CardField title={t`Reach of a pass`}><Text as="p" variant="title-md" className="tabular-nums">{t`${reach}%`}</Text></CardField>
                </div>
                <Text variant="content-compact" className="text-default-secondary">
                  {t`A passing test counts for the ${reach}% of an asset its check reaches, the rest of the asset at the declared coverage: the check sees the asset's TLS services, not its SSH or IKE flows. A failing asset counts as not protected, and an asset no test reached, or whose result is older than the validity of a test result, at the declared coverage.`}
                </Text>
              </div>
            )}
        </Block>

        {measuredCheckOf(layer.externalId) !== null && (
          <Block title={t`Findings`}>
            <Text variant="content-compact" className="text-default-secondary">
              <Trans>The findings a measurement rule counts against this layer, from every source, are on the control's Findings tab.</Trans>
            </Text>
            <Button asChild priority="secondary" className="self-start">
              <Link
                from="/$tenantId/{-$organizationId}/controls/$controlId"
                to="/$tenantId/{-$organizationId}/controls/$controlId/findings"
                params={{ controlId: control.id }}
                search={{ countsAgainst: layer.id }}
              >
                <Trans>Open the layer's findings</Trans>
              </Link>
            </Button>
          </Block>
        )}
      </div>
    </DisplayDrawer>
  );
};
