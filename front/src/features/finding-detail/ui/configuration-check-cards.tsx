import { Chip, Icon, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent, ReactNode } from 'react';
import type { CheckRef } from '../check-ref';
import type { CheckResult, CheckRun, CheckRunReading } from '../misconfiguration-reading-utils';
import { TooltipHintProvider } from '../../../components/shared';
import { formatDate, formatDateTime } from '../../../utils';
import { getConnectorIconBySource, getConnectorNameBySource } from '../../integrations';
import { checkRunReadings } from '../misconfiguration-reading-utils';
import { isCheckNameRef } from '../check-ref';
import { configurationCheckLabel } from '../misconfiguration-vocabulary';
import { DossierCard } from './dossier-card';
import { DossierField } from './dossier-field';
import { HistoryAvatar } from './history-avatar';
import { uniqueCheckLink } from './unique-check-link';

export const dossierLinkClassName = 'inline-flex items-center gap-1.5 text-filigran-brand-primary underline-offset-4 hover:underline';

export const DossierCardGrid: FunctionComponent<{ children: ReactNode }> = ({ children }) => (
  <div className="grid grid-cols-2 gap-x-6 gap-y-4">{children}</div>
);

export const DossierCardFooter: FunctionComponent<{ children: ReactNode }> = ({ children }) => (
  <div className="mt-auto border-t pt-4" style={{ borderColor: 'var(--border-elevation-subtle-soft)' }}>{children}</div>
);

interface ConfigurationCheckCardProps {
  checkRef: CheckRef,
  /** What the check is called: a compliance check's definition name, a misconfiguration's wording or kind. */
  name: string,
  /** On one asset's finding, the name opens the unique finding grouping the check across the estate. */
  linkToUnique: boolean,
  children: ReactNode,
  footer?: ReactNode,
}

/** What a configuration check is, as a CVE's record card says what the vulnerability is: nothing in it is particular to one check. */
export const ConfigurationCheckCard: FunctionComponent<ConfigurationCheckCardProps> = ({ checkRef, name, linkToUnique, children, footer }) => {
  const label = configurationCheckLabel(isCheckNameRef(checkRef) ? undefined : checkRef.check);
  return (
    <DossierCard label={label} className="h-full">
      <DossierCardGrid>
        <DossierField label={label} className="col-span-2">
          {linkToUnique
            ? uniqueCheckLink(checkRef, { className: dossierLinkClassName }, name)
            : <span>{name}</span>}
        </DossierField>
        {children}
      </DossierCardGrid>
      {footer !== undefined && <DossierCardFooter>{footer}</DossierCardFooter>}
    </DossierCard>
  );
};

/** The result of a check's latest run, null before any run spoke about it, `undetermined` when it could not tell. */
export const CheckResultChip: FunctionComponent<{ result: CheckResult | null }> = ({ result }) => {
  switch (result) {
    case null: return <Chip label={t`Not tested yet`} />;
    case 'failed': return <Chip severity="critical" label={t`Defect seen`} />;
    case 'undetermined': return <Chip severity="medium" label={t({ message: 'Undetermined', context: 'observation result' })} />;
    case 'passed': return <Chip severity="low" label={t`No defect seen`} />;
  }
};

export const OpenTestLink: FunctionComponent<{ href: string | null }> = ({ href }) => (href === null
  ? <Text as="span" variant="content-compact" className="text-default-secondary"><Trans>Test in OpenAEV, link unavailable</Trans></Text>
  : (
    <a href={href} target="_blank" rel="noopener noreferrer" className={dossierLinkClassName}>
      <Trans>Open the test in OpenAEV</Trans>
      <Icon name="external-link" size={16} />
    </a>
  ));

const checkRunText = (reading: CheckRunReading): string => {
  switch (reading) {
    case 'first-failed': return t`First test: the defect is seen, the finding is applicable.`;
    case 'first-passed': return t`First test: no defect seen, the check passes.`;
    case 'first-undetermined': return t`First test: the test could not tell, the finding is undetermined, to check.`;
    case 'failed': return t`The defect is seen: the finding becomes applicable.`;
    case 'failed-again': return t`The defect is seen again: the finding stays applicable.`;
    case 'passed': return t`No defect seen: the check passes.`;
    case 'passed-again': return t`Still no defect seen: the check still passes.`;
    case 'undetermined': return t`The test could not tell: the finding is undetermined, to check.`;
    case 'undetermined-again': return t`The test could not tell again: the finding stays undetermined, to check.`;
  }
};

interface CheckRunsProps {
  /** Newest first. */
  runs: ReadonlyArray<CheckRun> | undefined,
  /** Whether `runs` reaches the check's first run, which then reads as the first test. */
  complete: boolean,
  className?: string,
}

const NoRun: FunctionComponent = () => (
  <Text variant="content-compact" className="text-default-secondary"><Trans>No test has reported on this check yet.</Trans></Text>
);

/** The check's latest runs, each read against the one before it. */
export const CheckActivityCard: FunctionComponent<CheckRunsProps & { shown: number }> = ({ runs, complete, shown, className }) => {
  const readings = runs === undefined ? [] : checkRunReadings(runs, complete);
  return (
    <DossierCard label={t`Activity`} className={className}>
      {runs !== undefined && runs.length === 0 && <NoRun />}
      {runs !== undefined && runs.length > 0 && (
        <ul className="flex flex-col">
          {runs.slice(0, shown).map((run, index) => (
            <li key={run.id} className="flex items-center justify-between gap-3 border-b py-2.5" style={{ borderColor: 'var(--border-elevation-subtle-soft)' }}>
              <Text as="span" variant="content-base">{checkRunText(readings[index])}</Text>
              <Text as="span" variant="content-caption" className="shrink-0 text-default-secondary">{formatDate(run.observedAt)}</Text>
            </li>
          ))}
        </ul>
      )}
    </DossierCard>
  );
};

/** Every run the page read, with the connector that sent it, when it tested and when the result arrived. */
export const CheckRunHistoryCard: FunctionComponent<CheckRunsProps> = ({ runs, complete, className }) => {
  const readings = runs === undefined ? [] : checkRunReadings(runs, complete);
  return (
    <DossierCard label={t`History`} className={className}>
      {runs !== undefined && runs.length === 0 && <NoRun />}
      {runs !== undefined && runs.length > 0 && (
        <TooltipHintProvider>
          <ul className="flex flex-col">
            {runs.map((run, index) => {
              const name = run.source === null ? t`Unknown source` : (getConnectorNameBySource(run.source) ?? run.source);
              const checkedOn = formatDate(run.observedAt);
              return (
                <li key={run.id} className="flex items-center gap-3 border-b py-3" style={{ borderColor: 'var(--border-elevation-subtle-soft)' }}>
                  <HistoryAvatar name={name} icon={run.source === null ? null : getConnectorIconBySource(run.source)} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <Text as="span" variant="content-base">{checkRunText(readings[index])}</Text>
                    <Text as="span" variant="content-caption" className="text-default-secondary">{t`Checked on ${checkedOn}`}</Text>
                  </span>
                  <Text as="span" variant="content-caption" className="shrink-0 text-default-secondary">{formatDateTime(run.recordedAt)}</Text>
                </li>
              );
            })}
          </ul>
        </TooltipHintProvider>
      )}
    </DossierCard>
  );
};
