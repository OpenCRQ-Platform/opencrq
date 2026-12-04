import { Icon, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { Fragment, useState } from 'react';
import type { ChainStepKey, EntryProtection, EntryProvenance, EntryTechniqueView } from '../ransomware-engine-utils';
import { MetricInfo, SectionCard } from '../../../components/shared';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { formatDollar, formatFractionAsPercent } from '../../../utils';
import { MagnitudeBar } from '../../dashboard/components/slick-primitives';
import { chainSteps, entryLineTechniqueIds, entryProtection, entryTechniqueRows, formatAttemptsPerYear, formatEntryPart } from '../ransomware-engine-utils';

const stepLabel = (key: ChainStepKey): string => {
  switch (key) {
    case 'enter': return t`Gets in`;
    case 'rights': return t`Gains the rights it needs`;
    case 'reach': return t`Reaches the systems to encrypt`;
    case 'encrypt': return t`Encrypts them`;
    case 'notContained': return t`Is not contained first`;
  }
};

const TechniqueLabel: FunctionComponent<{ row: EntryTechniqueView }> = ({ row }) => {
  const ids = entryLineTechniqueIds(row.techniqueExternalId);
  return (
    <>
      <span className="font-medium">{ids.join(' + ')}</span>
      {' '}
      {row.name ?? (ids.length > 1 ? <Trans>Public-facing application exploit and external remote services, counted together</Trans> : null)}
    </>
  );
};

const ChainSteps: FunctionComponent<{ row: EntryTechniqueView }> = ({ row }) => (
  <Text as="ul" variant="content-compact" className="flex flex-col gap-1">
    {chainSteps(row).map((step) => (
      <li key={step.key} className="grid grid-cols-[minmax(0,14rem)_4rem_minmax(0,1fr)] items-center gap-3">
        <span className="text-default-secondary">{stepLabel(step.key)}</span>
        <span className="text-right font-medium">{formatFractionAsPercent(step.pass, 1)}</span>
        <MagnitudeBar ratio={step.pass} />
      </li>
    ))}
  </Text>
);

const Provenance: FunctionComponent<{ provenance: EntryProvenance }> = ({ provenance }) => (
  <Text as="div" variant="content-compact" className="text-default-secondary">
    {provenance.kind === 'sourced'
      ? (
        <>
          <Trans>Source:</Trans>
          {' '}
          {provenance.sources.map((source, index) => {
            const label = `${source.authors}, ${source.year}`;
            return (
              <Fragment key={`${source.authors}-${source.year}-${source.title}`}>
                {index > 0 && '; '}
                {source.url === null
                  ? <span title={source.title}>{label}</span>
                  : (
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      title={source.title}
                      className="text-filigran-brand-primary underline-offset-4 hover:underline"
                    >
                      {label}
                    </a>
                  )}
              </Fragment>
            );
          })}
        </>
      )
      : <Trans>Estimate, no source yet.</Trans>}
  </Text>
);

const EntryProtectionBlock: FunctionComponent<{ protection: EntryProtection, controlNames: ReadonlyMap<string, string> }> = ({ protection, controlNames }) => {
  const heading = t`What protects this entry`;
  if (protection.kind !== 'protected') {
    return (
      <section aria-label={heading} className="mt-3 flex flex-col gap-2">
        <Text as="h5" variant="content-compact-bold">{heading}</Text>
        <Text as="p" variant="content-compact" className="text-default-secondary">
          {protection.kind === 'unexposed'
            ? <Trans>Nothing on your declared estate is exposed to this entry.</Trans>
            : <Trans>No modelled control covers this entry.</Trans>}
        </Text>
      </section>
    );
  }
  const before = formatFractionAsPercent(protection.before, 1);
  const after = formatFractionAsPercent(protection.after, 1);
  return (
    <section aria-label={heading} className="mt-3 flex flex-col gap-2">
      <Text as="h5" variant="content-compact-bold">{heading}</Text>
      <Text as="p" variant="content-compact" className="text-default-secondary">
        <Trans>Chance to enter: {before} with no entry control, {after} with your controls.</Trans>
      </Text>
      <ul className="flex flex-col gap-2">
        {protection.controls.map((control) => (
          <li key={control.controlExternalId} className="grid grid-cols-[minmax(0,14rem)_4rem_minmax(0,1fr)] items-center gap-x-3 gap-y-0.5">
            <Text as="span" variant="content-compact">{controlNames.get(control.controlExternalId) ?? control.controlExternalId}</Text>
            <Text as="span" variant="content-compact-medium" className="text-right">{formatEntryPart(control.part)}</Text>
            <MagnitudeBar ratio={control.part} />
            <div className="col-start-1 col-end-4"><Provenance provenance={control.provenance} /></div>
          </li>
        ))}
      </ul>
    </section>
  );
};

const EntryTechniqueRowView: FunctionComponent<{
  row: EntryTechniqueView,
  largestAle: number,
  protection: EntryProtection,
  controlNames: ReadonlyMap<string, string>,
}> = ({ row, largestAle, protection, controlNames }) => {
  const [open, setOpen] = useState(false);
  const label = open ? t`Hide the steps` : t`Show the steps`;
  return (
    <Fragment>
      <tr style={{ borderTop: '1px solid var(--border-elevation-subtle-soft)' }}>
        <td className="py-3">
          <div className="flex items-center gap-2">
            <button type="button" aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen(!open)}>
              <Icon name={open ? 'chevron-down' : 'chevron-right'} size={16} />
            </button>
            <span><TechniqueLabel row={row} /></span>
          </div>
        </td>
        <td className="py-3 text-right">{formatAttemptsPerYear(row.attemptsMean)}</td>
        <td className="py-3 text-right">{formatFractionAsPercent(row.enterMean, 1)}</td>
        <td className="py-3 text-right">{formatFractionAsPercent(row.encryptChance, 1)}</td>
        <td className="py-3 text-right">{formatFractionAsPercent(row.successfulEntryShare, 1)}</td>
        <td className="min-w-40 py-3">
          {row.aleMean === null
            ? <EmptyValue />
            : (
              <div className="flex flex-col gap-1">
                <span className="text-right font-medium">
                  {formatDollar(row.aleMean)}
                  {row.aleShare !== null && <> ({formatFractionAsPercent(row.aleShare, 0)})</>}
                </span>
                <MagnitudeBar ratio={largestAle > 0 ? row.aleMean / largestAle : 0} />
              </div>
            )}
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={6} className="pb-3">
            <ChainSteps row={row} />
            <EntryProtectionBlock protection={protection} controlNames={controlNames} />
          </td>
        </tr>
      )}
    </Fragment>
  );
};

/** How each initial access technique fares in a run of the ransomware engine, from the attempt to the loss it adds. */
export const CrqEntryTechniqueCard: FunctionComponent<{ runId: string }> = ({ runId }) => {
  const trpc = useTRPC();
  const { data } = useQuery(trpc.crqIndicators.getEntryTechniqueBreakdown.queryOptions({ runId }));
  const { data: controlRows } = useQuery(trpc.crqIndicators.getEntryControlBreakdown.queryOptions({ runId }));
  const { data: capabilities } = useQuery(trpc.controlCapabilities.getControlCapabilities.queryOptions());
  const controlNames = new Map((capabilities ?? []).map((capability) => [capability.externalId, capability.name]));
  const rows = entryTechniqueRows(data ?? []);
  if (rows.length === 0) {
    return null;
  }
  const largestAle = Math.max(...rows.map((row) => row.aleMean ?? 0));

  return (
    <SectionCard
      title={(
        <span className="flex items-center gap-1">
          <Trans>Initial access techniques</Trans>
          <MetricInfo
            title={t`Initial access techniques`}
            what={<Trans>For each way in the attackers try, how often they try it, how often it lands, how often the attack goes on to encryption, and the annual loss it adds.</Trans>}
            how={<Trans>Chances are means per attempt over the simulated worlds. The chance to reach encryption multiplies the entry by the rights, reach and encryption steps and leaves out the attacks contained first. The loss amounts add up to the scenario's annual loss.</Trans>}
            caveat={<Trans>The share of entries is taken between the techniques that landed, not between those tried.</Trans>}
          />
        </span>
      )}
    >
      <table className="w-full">
        <thead>
          <tr>
            <Text as="th" variant="content-compact" scope="col" className="uppercase text-default-secondary text-left"><Trans>Technique</Trans></Text>
            <Text as="th" variant="content-compact" scope="col" className="uppercase text-default-secondary text-right"><Trans>Attempts per year</Trans></Text>
            <Text as="th" variant="content-compact" scope="col" className="uppercase text-default-secondary text-right"><Trans>Chance to enter</Trans></Text>
            <Text as="th" variant="content-compact" scope="col" className="uppercase text-default-secondary text-right"><Trans>Chance to reach encryption</Trans></Text>
            <Text as="th" variant="content-compact" scope="col" className="uppercase text-default-secondary text-right"><Trans>Share of entries</Trans></Text>
            <Text as="th" variant="content-compact" scope="col" className="uppercase text-default-secondary text-right"><Trans>Annual loss (share)</Trans></Text>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => <EntryTechniqueRowView
            key={row.id}
            row={row}
            largestAle={largestAle}
            protection={entryProtection(controlRows ?? [], row.techniqueExternalId, row.enterMean)}
            controlNames={controlNames}
          />)}
        </tbody>
      </table>
    </SectionCard>
  );
};
