import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { Text } from '@filigran/design-system';
import type { RunStepCounts as StepCounts } from '../run-types';
import { CardField } from '../../../components/shared';
import { syncFindingTypeLabel } from '../../integrations/sync-rule-vocabulary';
import { RunCount } from './run-count';

/** The type of finding a step counted apart, under the total of them all. */
const findingTypeTitle = (entity: StepCounts['entity']): string | null => {
  switch (entity) {
    case 'assets':
    case 'findings': return null;
    case 'cves': return syncFindingTypeLabel('cve');
    case 'weaknesses': return syncFindingTypeLabel('weakness');
    case 'tls_pqc_checks': return syncFindingTypeLabel('tls_pqc_check');
    case 'security_results': return syncFindingTypeLabel('security_result');
    default: return entity satisfies never;
  }
};

const stepTitle = (counts: StepCounts): string => {
  const findingType = findingTypeTitle(counts.entity);
  if (findingType !== null) {
    return findingType;
  }
  const step = counts.step === 'inventory' ? t`Inventory` : t`Observations`;
  if (counts.mode === 'full') {
    return t`${step}, full read`;
  }
  if (counts.mode === 'incremental') {
    return t`${step}, incremental read`;
  }
  return step;
};

const entityLabels = (entity: StepCounts['entity']) => ({
  ...(entity === 'assets'
    ? { read: t`Assets read`, written: t`Assets written`, created: t`Assets created`, removed: t`Assets removed`, skipped: t`Assets skipped` }
    : { read: t`Findings read`, written: t`Findings written`, created: t`Findings created`, removed: t`Findings removed`, skipped: t`Findings skipped` }),
  leftOut: t`Findings left out`,
});

const COUNT_KEYS = ['read', 'written', 'created', 'removed', 'skipped', 'leftOut'] as const;

/** The counts at least one row of the step knows: they are the columns every row of that step shares. */
const knownCounts = (stepCounts: Array<StepCounts>, step: StepCounts['step']) => COUNT_KEYS.filter(
  (key) => stepCounts.some((counts) => counts.step === step && counts[key] !== null),
);

/** An unknown count keeps its cell empty, so the counts after it stay under their own title. */
const Count: FunctionComponent<{ title: string, value: number | null }> = ({ title, value }) => (value === null
  ? <div aria-hidden="true" />
  : (
    <CardField title={title}>
      <RunCount value={value} />
    </CardField>
  ));

/**
 * What each step of a run counted, so a run that succeeded with nothing new reads as such. Renders
 * nothing for a kind that reports no step counts.
 *
 * Laid out on the columns of the run row's grid (a subgrid starting at `firstRow`): the step title takes a
 * row of its own, then the counts fill the row under it from the first column (read, written, created,
 * removed, skipped, left out under Name, Status, Operations, Total and the last column), so the 4 or 5
 * counts of a step never wrap and each count keeps its column from one run to the next. A count no row of
 * the step knows (created, which a bulk upsert cannot tell from updated) takes no column. One that only
 * some rows know (removed, counted for all findings but not per type) leaves an empty cell in the others.
 */
export const RunStepCounts: FunctionComponent<{ stepCounts: Array<StepCounts>, firstRow: number }> = ({ stepCounts, firstRow }) => {
  if (stepCounts.length === 0) {
    return null;
  }
  return (
    <div className="col-span-full grid grid-cols-subgrid gap-y-4" style={{ gridRowStart: firstRow }} data-testid="run-step-counts">
      {stepCounts.map((counts) => {
        const labels = entityLabels(counts.entity);
        return (
          <div key={`${counts.step}:${counts.entity}`} className="col-span-full grid grid-cols-subgrid items-start gap-y-4">
            <Text variant="content-compact-bold" className="col-span-full" data-testid="run-step-title">{stepTitle(counts)}</Text>
            <div className="col-span-full grid grid-cols-subgrid items-start gap-y-4" data-testid="run-step-count-row">
              {knownCounts(stepCounts, counts.step).map((key) => <Count key={key} title={labels[key]} value={counts[key]} />)}
            </div>
          </div>
        );
      })}
    </div>
  );
};
