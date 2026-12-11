import type { MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import { Icon, Spinner, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactNode } from 'react';
import { useDebounce } from 'use-debounce';
import type { MeasurementRuleDraft } from '../measurement-rules-utils';
import { AssetName } from '../../../components/shared/asset-name';
import { useTRPC } from '../../../lib';
import { openaevLink } from '../../../utils';
import { isReadableRegex } from '../../asset-dependencies/dependency-rules-utils';
import { misconfigurationDefectLabel } from '../../finding-detail/misconfiguration-vocabulary';
import { hasScenarioCondition, toScenarioConditions } from '../measurement-rules-utils';

const PREVIEW_DEBOUNCE_MS = 400;

const PreviewSection: FunctionComponent<{ children: ReactNode }> = ({ children }) => (
  <section aria-live="polite" className="flex flex-col gap-2">
    <Text as="h3" variant="title-xs">{t`Preview`}</Text>
    <div className="text-default-secondary">{children}</div>
  </section>
);

const FirstShown: FunctionComponent<{ shown: number, total: number }> = ({ shown, total }) => (total > shown
  ? <Text variant="content-compact" className="text-default-secondary">{plural(shown, { one: 'The first # is shown.', other: 'The first # are shown.' })}</Text>
  : null);

type ScenarioConditionsDraft = Pick<MeasurementRuleDraft, 'namePattern' | 'namePatternKind' | 'tag' | 'injectorType'>;

/** The OpenAEV scenarios the rule would attach if saved now, re-read as its conditions change. */
const ScenarioRulePreview: FunctionComponent<{ capabilityId: string | null, conditions: ScenarioConditionsDraft }> = ({ capabilityId, conditions }) => {
  const trpc = useTRPC();
  const [debounced] = useDebounce(conditions, PREVIEW_DEBOUNCE_MS, { equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b) });
  const input = toScenarioConditions(debounced);
  const readable = input.namePatternKind !== 'regex' || input.namePattern === null || isReadableRegex(input.namePattern);
  const ready = hasScenarioCondition(debounced) && readable;
  const preview = useQuery(trpc.measurementRules.previewScenarioRule.queryOptions(
    { ...input, capabilityId },
    { enabled: ready, placeholderData: (previous) => previous, retry: false },
  ));
  const { data: connectors } = useQuery(trpc.integrations.getConnectorsStatus.queryOptions());
  const openaevUrl = connectors?.openaev.url ?? null;

  if (!hasScenarioCondition(conditions)) {
    return <PreviewSection><Text variant="content-compact"><Trans>Add at least one condition: a rule without one would attach every OpenAEV scenario.</Trans></Text></PreviewSection>;
  }
  if (!readable) {
    return <PreviewSection><Text variant="content-compact"><Trans>Fix the name pattern to see the matching scenarios.</Trans></Text></PreviewSection>;
  }
  if (preview.isError) {
    return <PreviewSection><Text variant="content-compact" className="text-feedback-error-primary">{preview.error.message}</Text></PreviewSection>;
  }
  if (preview.data === undefined) {
    return <PreviewSection><Spinner label={t`Reading the matching scenarios`} /></PreviewSection>;
  }
  const { total, alreadyManual, suppressed, scenarios } = preview.data;
  return (
    <PreviewSection>
      <div className="flex flex-col gap-3">
        <Text variant="content-compact">
          {plural(total, { one: 'Attaches # OpenAEV scenario.', other: 'Attaches # OpenAEV scenarios.' })}
          {alreadyManual > 0 && ` ${plural(alreadyManual, { one: '# more already attached by hand is left as it is.', other: '# more already attached by hand are left as they are.' })}`}
          {suppressed > 0 && ` ${plural(suppressed, { one: '# more a person detached is never attached again.', other: '# more a person detached are never attached again.' })}`}
        </Text>
        {scenarios.length > 0 && (
          <ul aria-label={t`Matching OpenAEV scenarios`} className="flex flex-col divide-y divide-[color:var(--border-elevation-subtle)] rounded border border-elevation-subtle">
            {scenarios.map((scenario) => {
              const href = openaevLink(openaevUrl, scenario.openaevTenantId, { kind: 'scenario', scenarioId: scenario.openaevScenarioId });
              return (
                <li key={scenario.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <Text as="span" variant="content-compact" className="min-w-0 truncate text-default-primary">{scenario.name}</Text>
                  {scenario.goneAt !== null && <Text as="span" variant="content-compact">{t`Deleted in OpenAEV`}</Text>}
                  {scenario.goneAt === null && href !== null && (
                    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 hover:underline">
                      <Trans>Open in OpenAEV</Trans>
                      <Icon name="external-link" size={16} />
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <FirstShown shown={scenarios.length} total={total} />
      </div>
    </PreviewSection>
  );
};

/** The applicable findings of the kind, which the rule counts against its target once saved. */
const MisconfigurationRulePreview: FunctionComponent<{ check: MisconfigurationCheck, kind: MisconfigurationKind | null }> = ({ check, kind }) => {
  const trpc = useTRPC();
  const preview = useQuery(trpc.measurementRules.previewMisconfigurationRule.queryOptions(
    { check, kind: kind ?? 'not_checked' },
    { enabled: kind !== null, placeholderData: (previous) => previous, retry: false },
  ));

  if (kind === null) {
    return <PreviewSection><Text variant="content-compact"><Trans>Choose a kind of misconfiguration to see the findings this rule counts.</Trans></Text></PreviewSection>;
  }
  if (preview.isError) {
    return <PreviewSection><Text variant="content-compact" className="text-feedback-error-primary">{preview.error.message}</Text></PreviewSection>;
  }
  if (preview.data === undefined) {
    return <PreviewSection><Spinner label={t`Reading the matching findings`} /></PreviewSection>;
  }
  const { total, findings } = preview.data;
  return (
    <PreviewSection>
      <div className="flex flex-col gap-3">
        <Text variant="content-compact">
          {plural(total, { one: 'Counts # open finding against the target.', other: 'Counts # open findings against the target.' })}
        </Text>
        {findings.length > 0 && (
          <ul aria-label={t`Matching findings`} className="flex flex-col divide-y divide-[color:var(--border-elevation-subtle)] rounded border border-elevation-subtle">
            {findings.map((finding) => (
              <li key={finding.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <Text as="span" variant="content-compact" className="min-w-0 truncate text-default-primary">
                  <AssetName name={finding.assetName} derivedName={finding.assetDerivedName} />
                </Text>
                <Text as="span" variant="content-compact" className="shrink-0">
                  {misconfigurationDefectLabel(kind, finding.port)}
                </Text>
              </li>
            ))}
          </ul>
        )}
        <FirstShown shown={findings.length} total={total} />
      </div>
    </PreviewSection>
  );
};

interface MeasurementRulePreviewProps {
  draft: Pick<MeasurementRuleDraft, 'type' | 'capabilityId' | 'namePattern' | 'namePatternKind' | 'tag' | 'injectorType' | 'check' | 'kind'>,
}

export const MeasurementRulePreview: FunctionComponent<MeasurementRulePreviewProps> = ({ draft }) => (draft.type === 'openaev_scenario'
  ? <ScenarioRulePreview capabilityId={draft.capabilityId} conditions={draft} />
  : <MisconfigurationRulePreview check={draft.check} kind={draft.kind} />);
