import type { ObservationMessage } from './observation-message';
import { FINDING_DEFINITION_DESCRIPTION_MAX_LENGTH, MISCONFIGURATION_DETAIL_MAX_LENGTH, OBSERVATION_METADATA_LABEL_MAX_LENGTH, OBSERVATION_METADATA_MAX, OBSERVATION_METADATA_VALUE_MAX_LENGTH, REPORTED_CWE_IDS_MAX } from './constants';
import {
  OBSERVATION_CWE_ID,
  OBSERVATION_SHORT_TEXT_MAX_LENGTH,
  OBSERVATION_SOFTWARE_MAX,
  OBSERVATION_SOFTWARE_TEXT_MAX_LENGTH,
  OBSERVATION_TEXT_MAX_LENGTH,
  OBSERVATION_VERSION_MAX_LENGTH,
} from './observation-message';

const clean = (value: string): string => value.replaceAll('\u0000', '');

const cut = (value: string | null | undefined, max: number): string | null | undefined => (typeof value === 'string' ? clean(value).slice(0, max) : value);

/**
 * A connector's message cut to the bounds of the schema, so a value a source reads past a bound is
 * cut and never refused: a CWE the schema would refuse is left out, every text
 * and list is cut to its length and loses any U+0000, a technique id read in lower case or padded is
 * read as the id it spells. The id and the campaign's id are left as they are, since cutting a key
 * would make another observation.
 */
export const fitObservationMessage = (message: ObservationMessage): ObservationMessage => {
  const { subject, software } = message;
  return {
    ...message,
    subject: subject === undefined ? undefined : {
      ...subject,
      code: cut(subject.code, MISCONFIGURATION_DETAIL_MAX_LENGTH),
      name: cut(subject.name, MISCONFIGURATION_DETAIL_MAX_LENGTH),
      description: cut(subject.description, FINDING_DEFINITION_DESCRIPTION_MAX_LENGTH),
      cwe: subject.cwe?.filter((id) => OBSERVATION_CWE_ID.test(id)).slice(0, REPORTED_CWE_IDS_MAX),
    },
    test: message.test === undefined || message.test === null ? message.test : {
      ...message.test,
      technique: typeof message.test.technique === 'string' ? message.test.technique.trim().toUpperCase() : message.test.technique,
    },
    scope: message.scope === undefined ? undefined : clean(message.scope).slice(0, OBSERVATION_TEXT_MAX_LENGTH),
    provenance: message.provenance === undefined ? undefined : {
      ...message.provenance,
      campaign: message.provenance.campaign === undefined || message.provenance.campaign === null
        ? message.provenance.campaign
        : { ...message.provenance.campaign, name: cut(message.provenance.campaign.name, OBSERVATION_TEXT_MAX_LENGTH) },
      link: cut(message.provenance.link, OBSERVATION_TEXT_MAX_LENGTH),
    },
    severity: message.severity === undefined ? undefined : { ...message.severity, reported: cut(message.severity.reported, OBSERVATION_SHORT_TEXT_MAX_LENGTH) },
    software: software?.slice(0, OBSERVATION_SOFTWARE_MAX).map((item) => ({
      vendor: cut(item.vendor, OBSERVATION_SOFTWARE_TEXT_MAX_LENGTH),
      name: clean(item.name).slice(0, OBSERVATION_SOFTWARE_TEXT_MAX_LENGTH),
      version: clean(item.version).slice(0, OBSERVATION_SOFTWARE_TEXT_MAX_LENGTH),
    })),
    versions: message.versions === undefined
      ? undefined
      : { ...message.versions, installed: cut(message.versions.installed, OBSERVATION_VERSION_MAX_LENGTH), fixed: cut(message.versions.fixed, OBSERVATION_VERSION_MAX_LENGTH) },
    evidence: cut(message.evidence, OBSERVATION_TEXT_MAX_LENGTH),
    remediation: cut(message.remediation, OBSERVATION_TEXT_MAX_LENGTH),
    tags: message.tags?.map(clean).filter((tag) => tag.length > 0),
    metadata: message.metadata?.slice(0, OBSERVATION_METADATA_MAX).map((entry) => ({
      ...entry,
      label: clean(entry.label).slice(0, OBSERVATION_METADATA_LABEL_MAX_LENGTH),
      value: typeof entry.value === 'string' ? clean(entry.value).slice(0, OBSERVATION_METADATA_VALUE_MAX_LENGTH) : entry.value,
    })),
  };
};
