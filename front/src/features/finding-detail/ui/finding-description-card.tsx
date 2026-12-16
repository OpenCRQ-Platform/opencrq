import { Text } from '@filigran/design-system';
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
      <Text variant="content-base" className="min-w-0 whitespace-pre-line">{entry.description}</Text>
    </li>
  );
};

/** `description`, the finding's own text (a CVE's record), above what each source said the finding is. */
export const FindingDescriptionCard: FunctionComponent<{ description: string | null, descriptions: ReadonlyArray<SourceDescription> }> = ({ description, descriptions }) => (
  <DossierCard label={t`Description`}>
    <div className="flex flex-col gap-3">
      {description !== null && <Text variant="content-base">{description}</Text>}
      {descriptions.length > 0 && (
        <ul className="flex flex-col gap-3">
          {descriptions.map((entry) => <SourceDescriptionLine key={`${entry.source}:${entry.subSource ?? ''}`} entry={entry} />)}
        </ul>
      )}
      {description === null && descriptions.length === 0 && (
        <Text variant="content-base" className="text-default-secondary">
          <Trans>No description has been ingested for this CVE.</Trans>
        </Text>
      )}
    </div>
  </DossierCard>
);
