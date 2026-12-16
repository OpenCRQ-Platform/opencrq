import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { ObservationSource } from '@app/module/client';
import type { FunctionComponent } from 'react';
import { ReportingSourceLabel } from '../../integrations/components/source-stack';
import { observationSourceSlug } from '../observations-utils';
import { DossierCard } from './dossier-card';

export interface SourceDescription {
  source: ObservationSource,
  subSource: string | null,
  description: string,
}

const SourceDescriptionLine: FunctionComponent<{ entry: SourceDescription }> = ({ entry }) => {
  const slug = observationSourceSlug(entry.source);
  return (
    <li className="flex flex-col gap-1 sm:flex-row sm:gap-4">
      <span className="flex shrink-0 flex-wrap items-center gap-2 sm:w-56">
        {slug !== null && <ReportingSourceLabel source={slug} />}
        {entry.subSource !== null && <ReportingSourceLabel source={entry.subSource} />}
      </span>
      <p className="font-content-base text-content-base min-w-0 whitespace-pre-line">{entry.description}</p>
    </li>
  );
};

/** What each source said the finding is, one line per source, or `description` when none said. */
export const FindingDescriptionCard: FunctionComponent<{ description: string | null, descriptions: ReadonlyArray<SourceDescription> }> = ({ description, descriptions }) => (
  <DossierCard label={t`Description`}>
    {descriptions.length > 0 ? (
      <ul className="flex flex-col gap-3">
        {descriptions.map((entry) => <SourceDescriptionLine key={`${entry.source}:${entry.subSource ?? ''}`} entry={entry} />)}
      </ul>
    ) : description === null ? (
      <p className="font-content-base text-content-base text-default-secondary">
        <Trans>No description has been ingested for this CVE.</Trans>
      </p>
    ) : (
      <p className="font-content-base text-content-base">{description}</p>
    )}
  </DossierCard>
);
