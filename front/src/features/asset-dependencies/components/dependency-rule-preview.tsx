import { Spinner, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { useDebounce } from 'use-debounce';
import type { DependencyRuleConditionsDraft } from '../dependency-rules-utils';
import { AssetName } from '../../../components/shared/asset-name';
import { useTRPC } from '../../../lib';
import { getAssetCategoryLabel } from '../../../utils';
import { hasAnyCondition, isReadableRegex, toConditionsInput } from '../dependency-rules-utils';

const PREVIEW_DEBOUNCE_MS = 400;

interface DependencyRulePreviewProps {
  primaryAssetId: string | null,
  conditions: DependencyRuleConditionsDraft,
}

interface PreviewCounts {
  total: number,
  alreadyManual: number,
  suppressed: number,
  hidden: { total: number, alreadyManual: number, suppressed: number },
}

/** One sentence per count, each saying how many of its assets the reader's markings hide. */
const previewSummary = ({ total, alreadyManual, suppressed, hidden }: PreviewCounts): string => {
  const { total: hiddenTotal, alreadyManual: hiddenManual, suppressed: hiddenSuppressed } = hidden;
  const sentences = [hiddenTotal > 0
    ? t`Links ${plural(total, { one: '# supporting asset', other: '# supporting assets' })}, ${plural(hiddenTotal, { one: '# hidden by your clearance', other: '# hidden by your clearance' })}.`
    : plural(total, { one: 'Links # supporting asset.', other: 'Links # supporting assets.' })];
  if (alreadyManual > 0) {
    sentences.push(hiddenManual > 0
      ? t`${plural(alreadyManual, { one: '# more already linked by hand is left as it is', other: '# more already linked by hand are left as they are' })}, ${plural(hiddenManual, { one: '# hidden', other: '# hidden' })}.`
      : plural(alreadyManual, { one: '# more already linked by hand is left as it is.', other: '# more already linked by hand are left as they are.' }));
  }
  if (suppressed > 0) {
    sentences.push(hiddenSuppressed > 0
      ? t`${plural(suppressed, { one: '# more a person unlinked is never linked again', other: '# more a person unlinked are never linked again' })}, ${plural(hiddenSuppressed, { one: '# hidden', other: '# hidden' })}.`
      : plural(suppressed, { one: '# more a person unlinked is never linked again.', other: '# more a person unlinked are never linked again.' }));
  }
  return sentences.join(' ');
};

/** What the rule would link if saved now, re-read as its conditions change. */
export const DependencyRulePreview: FunctionComponent<DependencyRulePreviewProps> = ({ primaryAssetId, conditions }) => {
  const trpc = useTRPC();
  const [debounced] = useDebounce(conditions, PREVIEW_DEBOUNCE_MS, { equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b) });
  const input = toConditionsInput(debounced);
  const readable = input.namePatternKind !== 'regex' || input.namePattern === null || isReadableRegex(input.namePattern);
  const ready = primaryAssetId !== null && hasAnyCondition(debounced) && readable;
  const preview = useQuery(trpc.assetDependencies.previewDependencyRule.queryOptions(
    { ...input, primaryAssetId: primaryAssetId ?? '' },
    { enabled: ready, placeholderData: (previous) => previous, retry: false },
  ));

  let body;
  if (primaryAssetId === null) {
    body = <Text variant="content-compact"><Trans>Choose a primary asset to see the assets this rule links.</Trans></Text>;
  } else if (!hasAnyCondition(conditions)) {
    body = <Text variant="content-compact"><Trans>Add at least one condition: a rule without one would link every supporting asset.</Trans></Text>;
  } else if (!readable) {
    body = <Text variant="content-compact"><Trans>Fix the name pattern to see the matching assets.</Trans></Text>;
  } else if (preview.isError) {
    body = <Text variant="content-compact" className="text-feedback-error-primary">{preview.error.message}</Text>;
  } else if (preview.data === undefined) {
    body = <Spinner label={t`Reading the matching assets`} />;
  } else {
    const { assets } = preview.data;
    const listable = preview.data.total - preview.data.hidden.total;
    body = (
      <div className="flex flex-col gap-3">
        <Text variant="content-compact">{previewSummary(preview.data)}</Text>
        {assets.length > 0 && (
          <ul aria-label={t`Matching assets`} className="flex flex-col divide-y divide-[color:var(--border-elevation-subtle)] rounded border border-elevation-subtle">
            {assets.map((asset) => (
              <li key={asset.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <Text as="span" variant="content-compact"><AssetName name={asset.name} derivedName={asset.derivedName} /></Text>
                <Text as="span" variant="content-compact" className="text-default-secondary">{getAssetCategoryLabel(asset.categoryId)}</Text>
              </li>
            ))}
          </ul>
        )}
        {listable > assets.length && (
          <Text variant="content-compact" className="text-default-secondary">
            {plural(assets.length, { one: 'The first # is shown.', other: 'The first # are shown.' })}
          </Text>
        )}
      </div>
    );
  }

  return (
    <section aria-live="polite" className="flex flex-col gap-2">
      <Text as="h3" variant="title-xs">{t`Preview`}</Text>
      <div className="text-default-secondary">{body}</div>
    </section>
  );
};
