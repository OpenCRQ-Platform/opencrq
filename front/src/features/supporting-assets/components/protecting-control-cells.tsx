import { Chip, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { ControlResult, PostureSource } from '@app/module/client';
import type { FunctionComponent, ReactNode } from 'react';
import type { ProtectingControl, Tally, Verdicts } from '../protected-by-utils';
import { coverageLabel } from '../../controls/capability/ui/coverage-label';
import { effectivenessLabel, effectivenessTextClass, isScoredBand } from '../../controls/capability/ui/effectiveness-badge';
import { strengthLabel } from '../../controls/capability/ui/strength-label';
import { computeSoloEffectiveness, formatEffectivenessPercent } from '../../controls/capability/utils/capability-effectiveness';
import { StrengthCells } from '../../finding-score';
import { SourceStack } from '../../integrations/components/source-stack';
import { cn, EMPTY_VALUE, formatDate } from '../../../utils';
import { coverageCellsFilled, strengthCellsFilled, tallyLetThrough } from '../protected-by-utils';

const preventionText = ({ held, total }: Tally): string => t`Prevented ${held}/${total}`;

const detectionText = ({ held, total }: Tally): string => t`Detected ${held}/${total}`;

interface VerdictReading {
  key: 'prevention' | 'detection',
  label: string,
  tally: Tally,
}

export const verdictReadings = ({ prevention, detection }: Verdicts): Array<VerdictReading> => [
  ...(prevention === null ? [] : [{ key: 'prevention' as const, label: preventionText(prevention), tally: prevention }]),
  ...(detection === null ? [] : [{ key: 'detection' as const, label: detectionText(detection), tally: detection }]),
];

export const VerdictChip: FunctionComponent<{ reading: VerdictReading }> = ({ reading }) => (
  <Chip severity={tallyLetThrough(reading.tally) ? 'high' : 'low'} label={reading.label} />
);

export const NotAssessedText: FunctionComponent = () => (
  <span className="text-default-secondary">{t`Not assessed`}</span>
);

const LevelCell: FunctionComponent<{
  filled: number,
  value: string,
  note: ReactNode,
}> = ({ filled, value, note }) => (
  <span className="flex flex-col gap-0.5">
    <span className="flex items-center gap-2">
      <StrengthCells filled={filled} large />
      <span>{value}</span>
    </span>
    {note !== null && <Text as="span" variant="content-compact" className="text-default-secondary">{note}</Text>}
  </span>
);

const provenanceNote = (source: PostureSource, tenantValue: string, notesInherited: boolean | undefined): ReactNode => {
  if (source === 'scope') {
    return <Trans>tenant: {tenantValue}</Trans>;
  }
  return notesInherited === true ? <Trans>Inherited from the tenant</Trans> : null;
};

interface AxisCellProps {
  control: ProtectingControl,
  notesInherited?: boolean,
}

export const StrengthCell: FunctionComponent<AxisCellProps> = ({ control, notesInherited }) => {
  if (!control.assessed) {
    return <NotAssessedText />;
  }
  const tenantValue = control.tenantStrengthRung === null ? t`Not assessed` : strengthLabel(control.tenantStrengthRung);
  return (
    <LevelCell
      filled={strengthCellsFilled(control.strengthRung)}
      value={strengthLabel(control.strengthRung)}
      note={provenanceNote(control.strengthSource, tenantValue, notesInherited)}
    />
  );
};

export const CoverageCell: FunctionComponent<AxisCellProps> = ({ control, notesInherited }) => {
  if (!control.assessed) {
    return <NotAssessedText />;
  }
  const tenantValue = control.tenantCoverageBucket === null ? t`Not assessed` : coverageLabel(control.tenantCoverageBucket);
  return (
    <LevelCell
      filled={coverageCellsFilled(control.coverageBucket)}
      value={coverageLabel(control.coverageBucket)}
      note={provenanceNote(control.coverageSource, tenantValue, notesInherited)}
    />
  );
};

export const EffectivenessCell: FunctionComponent<{ control: ProtectingControl }> = ({ control }) => {
  if (!control.assessed) {
    return <NotAssessedText />;
  }
  const { band, score } = computeSoloEffectiveness(control);
  if (!isScoredBand(band)) {
    return <span className="text-default-secondary">{effectivenessLabel(band)}</span>;
  }
  return (
    <span className={cn('flex items-baseline gap-1.5', effectivenessTextClass(band))}>
      <span className="font-semibold tabular-nums">{formatEffectivenessPercent(score)}</span>
      <Text as="span" variant="content-compact">{effectivenessLabel(band)}</Text>
    </span>
  );
};

export const controlResultLabel = (result: ControlResult): string => {
  switch (result) {
    case 'failed': return t({ message: 'Failed', context: 'control result' });
    case 'passed': return t({ message: 'Passed', context: 'control result' });
    case 'untested': return t({ message: 'Untested', context: 'control result' });
  }
};

export const ResultCell: FunctionComponent<{ result: ControlResult }> = ({ result }) => {
  if (result === 'untested') {
    return <span className="text-default-secondary">{controlResultLabel(result)}</span>;
  }
  return <Chip severity={result === 'failed' ? 'critical' : 'low'} label={controlResultLabel(result)} />;
};

const Empty: FunctionComponent = () => <span className="text-default-secondary">{EMPTY_VALUE}</span>;

export const TallyCell: FunctionComponent<{ tally: Tally | null }> = ({ tally }) => {
  if (tally === null) {
    return <Empty />;
  }
  return (
    <span className={cn('tabular-nums', tallyLetThrough(tally) && 'font-medium text-icon-warning')}>
      {tally.held}/{tally.total}
    </span>
  );
};

export const CountCell: FunctionComponent<{ count: number | null, warns: boolean }> = ({ count, warns }) => {
  if (count === null) {
    return <Empty />;
  }
  return <span className={cn('tabular-nums', warns && count > 0 && 'font-medium text-icon-warning')}>{count}</span>;
};

export const DateCell: FunctionComponent<{ at: string | Date | null }> = ({ at }) => (at === null ? <Empty /> : <span>{formatDate(at)}</span>);

export const SourcesCell: FunctionComponent<{ sources: ReadonlyArray<string> }> = ({ sources }) =>
  (sources.length === 0 ? <Empty /> : <SourceStack sources={sources} />);
