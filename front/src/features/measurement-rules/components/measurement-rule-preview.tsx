import type { MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import { Spinner, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactNode } from 'react';
import type { MeasurementRuleDraft } from '../measurement-rules-utils';
import { AssetName } from '../../../components/shared/asset-name';
import { useTRPC } from '../../../lib';
import { misconfigurationDefectLabel } from '../../finding-detail/misconfiguration-vocabulary';

const PreviewSection: FunctionComponent<{ children: ReactNode }> = ({ children }) => (
  <section aria-live="polite" className="flex flex-col gap-2">
    <Text as="h3" variant="title-xs">{t`Preview`}</Text>
    <div className="text-default-secondary">{children}</div>
  </section>
);

const FirstShown: FunctionComponent<{ shown: number, total: number }> = ({ shown, total }) => (total > shown
  ? <Text variant="content-compact" className="text-default-secondary">{plural(shown, { one: 'The first # is shown.', other: 'The first # are shown.' })}</Text>
  : null);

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
  draft: Pick<MeasurementRuleDraft, 'check' | 'kind'>,
}

export const MeasurementRulePreview: FunctionComponent<MeasurementRulePreviewProps> = ({ draft }) =>
  <MisconfigurationRulePreview check={draft.check} kind={draft.kind} />;
