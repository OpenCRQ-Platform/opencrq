import { Button, Icon, Paper, Text, Tooltip, TooltipContent, TooltipTrigger } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { FINDING_LIST_STATES } from '@app/module/client';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement, ReactNode } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { ProtectingControl, ProtectingTechnique, ResultLine, Verdicts } from '../protected-by-utils';
import { ControlIdPill, CutText, DisplayDrawer, TooltipHintProvider } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { ProofMeter } from '../../controls/capability/ui/proof-meter';
import { MonoChip } from '../../finding-detail/ui/mono-chip';
import { configurationCheckName } from '../../finding-detail/misconfiguration-vocabulary';
import { cn, formatDate, formatFindingListStates } from '../../../utils';
import { findingTypeLabel } from '../../findings-home/ui/finding-type-filter';
import { fleetTotal, isTestedScope, resultLineFindingType, tallyLetThrough, testedTechniqueIds } from '../protected-by-utils';
import {
  controlResultLabel,
  CountCell,
  CoverageCell,
  DateCell,
  EffectivenessCell,
  ResultCell,
  SourcesCell,
  StrengthCell,
  TallyCell,
  VerdictChip,
  verdictReadings,
} from './protecting-control-cells';

const BORDER = 'border-[color:var(--border-elevation-subtle-soft)]';

const Caption: FunctionComponent<{ children: ReactNode }> = ({ children }) => (
  <span className="font-content-caption text-content-caption uppercase tracking-[var(--tracking-relaxed)] text-default-secondary">
    {children}
  </span>
);

const techniqueCountText = (count: number): string => plural(count, { one: '# technique', other: '# techniques' });

const PostureTile: FunctionComponent<{ label: string, children: ReactNode }> = ({ label, children }) => (
  <Paper elevation={1} className="flex flex-col gap-2.5 p-4">
    <Caption>{label}</Caption>
    {children}
  </Paper>
);

/** Outside any scope every value is the tenant's own, so no provenance is stated. */
const PostureTiles: FunctionComponent<{ control: ProtectingControl, scopeSelected: boolean }> = ({ control, scopeSelected }) => {
  const inherited = control.strengthSource === 'tenant' && control.coverageSource === 'tenant';
  const notesInherited = scopeSelected && !inherited;
  return (
    <div className="flex flex-col gap-2.5">
      <Caption><Trans>Declared posture</Trans></Caption>
      <div className="grid grid-cols-[repeat(3,minmax(0,1fr))] gap-3">
        <PostureTile label={t`Strength`}><StrengthCell control={control} notesInherited={notesInherited} /></PostureTile>
        <PostureTile label={t`Coverage`}><CoverageCell control={control} notesInherited={notesInherited} /></PostureTile>
        <PostureTile label={t`Effectiveness`}><EffectivenessCell control={control} /></PostureTile>
      </div>
      {scopeSelected && control.assessed && inherited && (
        <Text as="span" variant="content-compact" className="text-default-secondary"><Trans>Inherited from the tenant</Trans></Text>
      )}
    </div>
  );
};

const ProofTile: FunctionComponent<{
  label: string,
  verdicts: Verdicts | null,
  neverTestedLabel: string,
  caption: string,
}> = ({ label, verdicts, neverTestedLabel, caption }) => (
  <Paper elevation={1} className="flex flex-col gap-2.5 p-4">
    <Caption>{label}</Caption>
    {verdicts === null ? (
      <span className="text-default-secondary">{neverTestedLabel}</span>
    ) : (
      <>
        {verdictReadings(verdicts).map((reading) => (
          <div key={reading.key} className="flex flex-col gap-2.5">
            <span><VerdictChip reading={reading} /></span>
            <ProofMeter ratio={reading.tally.held / reading.tally.total} tone={tallyLetThrough(reading.tally) ? 'warning' : 'positive'} />
          </div>
        ))}
        <Text as="span" variant="content-compact" className="text-default-secondary">{caption}</Text>
      </>
    )}
  </Paper>
);

const ProofTiles: FunctionComponent<{ control: ProtectingControl }> = ({ control }) => {
  const here = control.testedHere;
  const hereCaption = here === null
    ? ''
    : [techniqueCountText(testedTechniqueIds(control).length), ...(here.lastRunAt === null ? [] : [formatDate(here.lastRunAt)])].join(' · ');
  const fleet = fleetTotal(control);
  return (
    <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3">
      <ProofTile label={t`Tested on this asset`} verdicts={here} neverTestedLabel={t`Never tested here`} caption={hereCaption} />
      <ProofTile
        label={t`Tested in the fleet`}
        verdicts={fleet.techniqueCount === 0 ? null : fleet.verdicts}
        neverTestedLabel={t`Never tested anywhere`}
        caption={techniqueCountText(fleet.techniqueCount)}
      />
    </div>
  );
};

const Section: FunctionComponent<{ title: ReactNode, children: ReactNode }> = ({ title, children }) => (
  <section className={cn('flex flex-col gap-4 rounded-[var(--radius-sm)] border p-[16px_20px_20px]', BORDER)}>
    {title}
    {children}
  </section>
);

const resultLineName = (line: ResultLine): string => {
  if (line.checkName !== null) {
    return line.checkName;
  }
  return line.misconfigurationKind === null ? t`Simulated attacks` : configurationCheckName(line.misconfigurationKind);
};

type ResultRow = ResultLine & { id: string };

const resultColumns = (): Array<ColumnDefWithOptionsHeader<ResultRow, unknown>> => [
  { id: 'source', header: t`Source`, size: 80, cell: ({ row }): ReactElement => <SourcesCell sources={row.original.sources} /> },
  { id: 'check', header: t`Check`, size: 200, cell: ({ row }): ReactElement => <CutText value={resultLineName(row.original)} /> },
  { id: 'type', header: t`Type`, size: 130, cell: ({ row }): ReactElement => <CutText value={findingTypeLabel(resultLineFindingType(row.original.type))} /> },
  {
    id: 'result',
    header: t`Result`,
    size: 110,
    cell: ({ row }): ReactElement => <ResultCell result={row.original.failing > 0 ? 'failed' : 'passed'} />,
  },
  { id: 'failing', header: t`Failing`, size: 90, cell: ({ row }): ReactElement => <CountCell count={row.original.failing} warns /> },
  { id: 'passed', header: t`Passed`, size: 90, cell: ({ row }): ReactElement => <CountCell count={row.original.passed} warns={false} /> },
  { id: 'lastResultAt', header: t`Last result`, size: 130, cell: ({ row }): ReactElement => <DateCell at={row.original.lastResultAt} /> },
];

const ResultsOnAsset: FunctionComponent<{ control: ProtectingControl, supportingAssetId: string }> = ({ control, supportingAssetId }) => {
  const findingCount = control.findingCount;
  return (
    <Section
      title={(
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Text as="h3" variant="title-xs"><Trans>Results on this asset</Trans></Text>
            {control.result !== 'untested' && <ResultCell result={control.result} />}
          </div>
          {findingCount > 0 && (
            <Button asChild priority="secondary" size="sm">
              <Link
                from="/$tenantId/{-$organizationId}"
                to="assets/$supportingAssetId/findings"
                params={{ supportingAssetId }}
                search={{ state: formatFindingListStates(FINDING_LIST_STATES), control: control.externalId }}
              >
                {plural(findingCount, { one: 'See the finding', other: 'See the # findings' })}
              </Link>
            </Button>
          )}
        </div>
      )}
    >
      {control.results.length === 0 ? (
        <span className="text-default-secondary">{controlResultLabel('untested')}</span>
      ) : (
        <DataPageLayout
          data={control.results.map((line) => ({ ...line, id: `${line.type}:${line.misconfigurationKind ?? ''}` }))}
          columns={resultColumns()}
          storageKey="protecting-control-results"
          enableSorting={false}
          hideToolbar
          fixedColumnWidths
        />
      )}
    </Section>
  );
};

type TechniqueRow = ProtectingTechnique & { id: string };

const techniqueColumns = (): Array<ColumnDefWithOptionsHeader<TechniqueRow, unknown>> => [
  { id: 'externalId', header: t`ID`, size: 120, cell: ({ row }): ReactElement => <MonoChip>{row.original.externalId}</MonoChip> },
  {
    id: 'name',
    header: t`Technique`,
    size: 160,
    cell: ({ row }): ReactElement => <CutText value={row.original.name ?? row.original.externalId} />,
  },
  { id: 'prevented', header: t`Prevented`, size: 84, cell: ({ row }): ReactElement => <TallyCell tally={row.original.here.prevention} /> },
  { id: 'detected', header: t`Detected`, size: 84, cell: ({ row }): ReactElement => <TallyCell tally={row.original.here.detection} /> },
  { id: 'lastRunAt', header: t`Last run`, size: 104, cell: ({ row }): ReactElement => <DateCell at={row.original.here.lastRunAt} /> },
  { id: 'fleetPrevented', header: t`Fleet prevented`, size: 104, cell: ({ row }): ReactElement => <TallyCell tally={row.original.fleet.prevention} /> },
  { id: 'fleetDetected', header: t`Fleet detected`, size: 104, cell: ({ row }): ReactElement => <TallyCell tally={row.original.fleet.detection} /> },
  {
    id: 'assetCount',
    header: t`Assets tested`,
    size: 96,
    cell: ({ row }): ReactElement => <CountCell count={isTestedScope(row.original.fleet) ? row.original.fleet.assetCount : null} warns={false} />,
  },
];

const Techniques: FunctionComponent<{ techniques: Array<ProtectingTechnique> }> = ({ techniques }) => {
  const techniqueCount = techniques.length;
  return (
    <div className="flex flex-col gap-2">
      <Caption><Trans>Techniques ({techniqueCount})</Trans></Caption>
      <DataPageLayout
        data={techniques.map((technique) => ({ ...technique, id: technique.mitreTechniqueId }))}
        columns={techniqueColumns()}
        storageKey="protecting-control-techniques"
        enableSorting={false}
        hideToolbar
        fixedColumnWidths
      />
    </div>
  );
};

const OpenAevResultsTitle: FunctionComponent = () => (
  <h3 className="flex items-center gap-2.5">
    <img src="/img/icon-openaev.png" alt="" className="size-5" />
    <Text as="span" variant="title-xs"><Trans>OpenAEV results</Trans></Text>
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={t`About the OpenAEV results`}
          className="inline-flex size-6 shrink-0 cursor-help items-center justify-center rounded-[var(--radius-sm)] border-0 bg-transparent p-0 text-default-secondary hover:text-default-primary"
        >
          <Icon name="info" size={16} />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-75">
        <Trans>
          Attacks OpenAEV simulated on the techniques this control covers, read from the security platforms that implement it.
          “Prevented 1/2”: one attack in two was blocked. The fleet gathers every asset of the scope.
        </Trans>
      </TooltipContent>
    </Tooltip>
  </h3>
);

interface ProtectingControlDrawerProps {
  control: ProtectingControl | null,
  tenantId: string,
  supportingAssetId: string,
  scopeSelected: boolean,
  onClose: () => void,
}

export const ProtectingControlDrawer: FunctionComponent<ProtectingControlDrawerProps> = ({ control, tenantId, supportingAssetId, scopeSelected, onClose }) => {
  if (control === null) {
    return null;
  }
  return (
    <DisplayDrawer
      open
      onClose={onClose}
      size="lg"
      badge={<ControlIdPill externalId={control.externalId} />}
      // The first focusable element is the info icon of the OpenAEV results, whose tooltip would open on every opening.
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        if (event.currentTarget instanceof HTMLElement) {
          event.currentTarget.focus();
        }
      }}
      title={control.name}
    >
      <TooltipHintProvider>
        <div className="flex flex-col gap-6">
          <Link
            to="/$tenantId/{-$organizationId}/controls/$controlId/overview"
            params={{ tenantId, controlId: control.capabilityId }}
            className="w-fit text-filigran-brand-primary underline-offset-4 hover:underline"
          >
            <Trans>Open the control</Trans>
          </Link>
          <PostureTiles control={control} scopeSelected={scopeSelected} />
          <ResultsOnAsset control={control} supportingAssetId={supportingAssetId} />
          <Section title={<OpenAevResultsTitle />}>
            {control.testable
              ? <ProofTiles control={control} />
              : <span className="text-default-secondary"><Trans>Not testable by OpenAEV</Trans></span>}
            {control.standsOn.length > 0 && <Techniques techniques={control.standsOn} />}
          </Section>
        </div>
      </TooltipHintProvider>
    </DisplayDrawer>
  );
};
