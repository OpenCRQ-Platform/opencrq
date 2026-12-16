import { Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { ObservationSource } from '@app/module/client';
import type { FunctionComponent } from 'react';
import { reportingSourceName } from '../../integrations/components/source-stack';
import { observationSourceSlug } from '../observations-utils';
import { DossierCard } from './dossier-card';

export interface SourceDescription {
  source: ObservationSource,
  subSource: string | null,
  description: string,
}

const SourceCaption: FunctionComponent<{ entry: SourceDescription }> = ({ entry }) => {
  const slug = observationSourceSlug(entry.source);
  const sender = slug === null ? null : reportingSourceName(slug);
  const tool = entry.subSource === null ? null : reportingSourceName(entry.subSource);
  return (
    <Text as="span" variant="content-caption" className="text-default-secondary">
      {tool !== null && sender !== null ? <Trans>{tool} via {sender}</Trans> : (tool ?? sender)}
    </Text>
  );
};

/**
 * `description`, the finding's own text (a CVE's record), above what the sources said the finding is.
 * A single source's text stands alone; the sources are named only to tell several texts apart.
 */
export const FindingDescriptionCard: FunctionComponent<{ description: string | null, descriptions: ReadonlyArray<SourceDescription> }> = ({ description, descriptions }) => (
  <DossierCard label={t`Description`}>
    <div className="flex flex-col gap-3">
      {description !== null && <Text variant="content-base">{description}</Text>}
      {descriptions.length === 1 && <Text variant="content-base" className="whitespace-pre-line">{descriptions[0].description}</Text>}
      {descriptions.length > 1 && (
        <ul className="flex flex-col gap-3">
          {descriptions.map((entry) => (
            <li key={`${entry.source}:${entry.subSource ?? ''}`} className="flex flex-col gap-0.5">
              <Text variant="content-base" className="whitespace-pre-line">{entry.description}</Text>
              <SourceCaption entry={entry} />
            </li>
          ))}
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
