import type { FunctionComponent } from 'react';
import { Trans } from '@lingui/react/macro';
import { Text } from '@filigran/design-system';
import type { CapabilityAssessedBy } from '../types/capability';
import { formatRelativeTime } from '../../../../utils';
import { joinSourceNames } from '../utils/assessment-axes-utils';

interface AssessmentProvenanceLineProps {
  at: string | Date | null,
  by: CapabilityAssessedBy | null,
  /** The sources of a derived value; null when a user declared it. */
  derivedFrom: ReadonlyArray<string> | null,
}

export const AssessmentProvenanceLine: FunctionComponent<AssessmentProvenanceLineProps> = ({ at, by, derivedFrom }) => {
  if (at === null) {
    return null;
  }
  const when = formatRelativeTime(at);
  if (derivedFrom !== null) {
    const author = by?.name ?? null;
    if (derivedFrom.length === 0) {
      return (
        <Text variant="content-compact" className="text-default-secondary">
          {author === null ? <Trans>Derived {when}</Trans> : <Trans>Adopted {when} by {author}</Trans>}
        </Text>
      );
    }
    const connectorName = joinSourceNames(derivedFrom);
    return (
      <Text variant="content-compact" className="text-default-secondary">
        {author === null
          ? <Trans>Derived from {connectorName} {when}</Trans>
          : <Trans>Adopted from {connectorName} {when} by {author}</Trans>}
      </Text>
    );
  }
  if (by === null) {
    return (
      <Text variant="content-compact" className="text-default-secondary">
        <Trans>Declared {when} by a deleted user</Trans>
      </Text>
    );
  }
  if (by.name === null) {
    return (
      <Text variant="content-compact" className="text-default-secondary">
        <Trans>Declared {when}</Trans>
      </Text>
    );
  }
  const author = by.name;
  return (
    <Text variant="content-compact" className="text-default-secondary">
      <Trans>Declared {when} by {author}</Trans>
    </Text>
  );
};
