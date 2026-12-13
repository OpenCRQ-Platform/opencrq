import { Chip, Icon, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent, ReactNode } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../../components/ui/data-table-types';
import type { CoveredTechniqueTestReading, TechniqueTestReading } from '../types/validation';
import { EmptyValue } from '../../../../components/ui/empty-value';
import { feedbackFigureColor } from '../../../finding-score';
import { efficacyVerdict, formatEnginePercent } from '../utils/engine-efficacy-utils';
import { heldOfTestsText, hostResultText, hostsOfScopeText, testResultText } from '../ui/test-result-text';

/** The figure in the warning tone where the tests pulled the declaration down. */
export const efficacyFigureColor = (reading: Pick<CoveredTechniqueTestReading, 'tested' | 'declared' | 'efficacy'>): string | undefined =>
  (efficacyVerdict(reading) === 'lowered' ? feedbackFigureColor('warning') : undefined);

/** What OpenAEV observed of a control on a technique and function: its tests, then the hosts they ran on. */
export const OpenAevResult: FunctionComponent<{ reading: TechniqueTestReading | undefined }> = ({ reading }) => {
  if (reading === undefined) {
    return <EmptyValue />;
  }
  if (reading.tested === null) {
    return <span className="text-default-secondary"><Trans>Not tested</Trans></span>;
  }
  return (
    <span className="flex flex-col">
      <span>{testResultText(reading.function, reading.tested)}</span>
      <Text as="span" variant="content-compact" className="text-default-secondary">{hostResultText(reading.tested)}</Text>
    </span>
  );
};

/** OpenAEV tested the control on a technique no active link ties it to, which an uncovered reading alone does not say. */
export const isTestedNotDeclared = (reading: TechniqueTestReading, isUnlinked: boolean): boolean =>
  !reading.covered && reading.tested !== null && isUnlinked;

/**
 * The engine efficacy alone; "Not covered" where the control does not cover the technique, a warning
 * where it is not linked to it and was tested there all the same.
 */
export const EngineEfficacyValue: FunctionComponent<{
  reading: TechniqueTestReading,
  isUnlinked: boolean,
}> = ({ reading, isUnlinked }) => {
  if (isTestedNotDeclared(reading, isUnlinked)) {
    return (
      <Chip
        severity="high"
        startIcon={<Icon name="triangle-alert" size={16} />}
        label={t({ message: 'Not declared', context: 'engine efficacy' })}
      />
    );
  }
  if (!reading.covered) {
    return <span className="text-default-secondary"><Trans context="engine efficacy">Not covered</Trans></span>;
  }
  const color = efficacyFigureColor(reading);
  return <span className="font-medium" style={color === undefined ? undefined : { color }}>{formatEnginePercent(reading.efficacy)}</span>;
};

/** The engine efficacy, the declaration under it, for a surface that has no column of its own for the declaration. */
export const EngineEfficacyFigure: FunctionComponent<{
  reading: TechniqueTestReading,
  isUnlinked: boolean,
}> = ({ reading, isUnlinked }) => {
  if (!reading.covered || isTestedNotDeclared(reading, isUnlinked)) {
    return <EngineEfficacyValue reading={reading} isUnlinked={isUnlinked} />;
  }
  const declared = formatEnginePercent(reading.declared);
  return (
    <span className="flex flex-col">
      <EngineEfficacyValue reading={reading} isUnlinked={isUnlinked} />
      <Text as="span" variant="content-compact" className="text-default-secondary"><Trans>Declared {declared}</Trans></Text>
    </span>
  );
};

/** The declared efficacy of a covered technique, a dash where the control does not cover it. */
export const DeclaredEfficacy: FunctionComponent<{ reading: TechniqueTestReading | undefined }> = ({ reading }) =>
  (reading?.covered === true ? <span>{formatEnginePercent(reading.declared)}</span> : <EmptyValue />);

/** "1 of 2": the tests that held, "Not tested" where none ran. */
export const TestsHeldCount: FunctionComponent<{ reading: TechniqueTestReading | undefined }> = ({ reading }) => {
  if (reading === undefined) {
    return <EmptyValue />;
  }
  return reading.tested === null
    ? <span className="text-default-secondary"><Trans>Not tested</Trans></span>
    : <span className="tabular-nums">{heldOfTestsText(reading.tested)}</span>;
};

export const HostsTestedCount: FunctionComponent<{ reading: TechniqueTestReading | undefined }> = ({ reading }) =>
  (reading === undefined || reading.tested === null ? <EmptyValue /> : <span className="tabular-nums">{hostsOfScopeText(reading.tested)}</span>);

/** The id of the efficacy's figure column, which the "i" column beside it is shown with. */
export const ENGINE_EFFICACY_COLUMN_ID = 'engineEfficacy';

/** Its widest content, the "Not declared" chip, and its padding: any wider pushes the "i" away from the figure. */
export const ENGINE_EFFICACY_COLUMN_SIZE = 160;

/**
 * The column holding the efficacy's "i", right after the figure's: one column of its own puts every "i"
 * on the same vertical, whatever each figure's width in the reader's language. It stays out of the
 * columns menu and empties when the reader hides the figure, which it explains.
 */
export const efficacyExplanationColumn = <T extends object>(cell: (row: T) => ReactNode): ColumnDefWithOptionsHeader<T, unknown> => ({
  id: 'engineEfficacyExplanation',
  header: ({ table }) => (table.getColumn(ENGINE_EFFICACY_COLUMN_ID)?.getIsVisible() === false
    ? null
    : <span className="sr-only">{t`How the engine efficacy is computed`}</span>),
  optionsHeader: () => null,
  size: 56,
  enableSorting: false,
  enableHiding: false,
  enableResizing: false,
  cell: ({ row, table }) => (table.getColumn(ENGINE_EFFICACY_COLUMN_ID)?.getIsVisible() === false ? null : cell(row.original)),
});

/**
 * The sizing of a table's last column: no width of its own (the table reads -1 as none), so it takes the
 * room the table has to spare, rather than every column sharing it and pushing the efficacy's "i" away
 * from its figure.
 */
export const FILLS_SPARE_WIDTH = { size: -1, minSize: -1 } as const;
