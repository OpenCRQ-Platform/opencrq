import type { ExpectationFunction, FindingDefinitionKind, MappingRuleTextMatch } from '@app/module/client';
import { Spinner, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactNode } from 'react';
import { AssetName } from '../../../components/shared/asset-name';
import { useTRPC } from '../../../lib';
import { ruleTimeoutMessage } from '../measurement-rule-refusals';

const PreviewSection: FunctionComponent<{ children: ReactNode }> = ({ children }) => (
  <section aria-live="polite" className="flex flex-col gap-2">
    <Text as="h3" variant="title-xs">{t`Preview`}</Text>
    <div className="text-default-secondary">{children}</div>
  </section>
);

const FirstShown: FunctionComponent<{ shown: number, total: number }> = ({ shown, total }) => (total > shown
  ? <Text variant="content-compact" className="text-default-secondary">{plural(shown, { one: 'The first # is shown.', other: 'The first # are shown.' })}</Text>
  : null);

const onPort = (name: string, port: number | null): string => (port === null ? name : t`${name} on port ${port}`);

interface PreviewCondition {
  source: string | null,
  subSource: string | null,
  kind: FindingDefinitionKind | null,
  code: { match: MappingRuleTextMatch, value: string } | null,
  name: { match: MappingRuleTextMatch, value: string } | null,
  testsFamily: string | null,
  testsFunction: ExpectationFunction | null,
}

export const MeasurementRulePreview: FunctionComponent<{ condition: PreviewCondition }> = ({ condition }) => {
  const trpc = useTRPC();
  const preview = useQuery(trpc.measurementRules.previewMappingRule.queryOptions(
    { condition },
    { placeholderData: (previous) => previous, retry: false },
  ));

  if (preview.isError) {
    return <PreviewSection><Text variant="content-compact" className="text-feedback-error-primary">{ruleTimeoutMessage(preview.error.data?.reason) ?? preview.error.message}</Text></PreviewSection>;
  }
  if (preview.data === undefined) {
    return <PreviewSection><Spinner label={t`Reading the matching findings`} /></PreviewSection>;
  }
  const { total, definitions, findings } = preview.data;
  return (
    <PreviewSection>
      <div className="flex flex-col gap-3">
        <Text variant="content-compact">
          {plural(total, { one: 'Maps # open finding to the target.', other: 'Maps # open findings to the target.' })}
          {total > 0 && ` ${plural(definitions, { one: 'They are filed under # definition.', other: 'They are filed under # definitions.' })}`}
        </Text>
        {findings.length > 0 && (
          <ul aria-label={t`Matching findings`} className="flex flex-col divide-y divide-[color:var(--border-elevation-subtle)] rounded border border-elevation-subtle">
            {findings.map((finding) => (
              <li key={finding.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <Text as="span" variant="content-compact" className="min-w-0 truncate text-default-primary">
                  <AssetName name={finding.assetName} derivedName={finding.assetDerivedName} />
                </Text>
                <Text as="span" variant="content-compact" className="shrink-0">
                  {onPort(finding.definitionName, finding.port)}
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
