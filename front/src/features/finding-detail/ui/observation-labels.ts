import { t } from '@lingui/core/macro';
import type { ExpectationFunction, ObservationResult, ObservationSource, ObservationStatus, TechniqueRole } from '@app/module/client';
import { reportingSourceName } from '../../integrations/components/source-stack';
import { observationSourceSlug } from '../observations-utils';

export const observationStatusLabel = (status: ObservationStatus): string => {
  switch (status) {
    case 'open': return t({ message: 'Open', context: 'observation status' });
    case 'fixed': return t({ message: 'Fixed', context: 'observation status' });
    case 'withdrawn': return t({ message: 'Withdrawn', context: 'observation status' });
    case 'not_reported': return t({ message: 'Not reported', context: 'observation status' });
    case 'retired': return t({ message: 'Retired', context: 'observation status' });
  }
};

export const observationResultLabel = (result: ObservationResult): string => {
  switch (result) {
    case 'fail': return t({ message: 'Failed', context: 'observation result' });
    case 'warning': return t({ message: 'Undetermined', context: 'observation result' });
    case 'pass': return t({ message: 'Passed', context: 'observation result' });
  }
};

export const observationResultSeverity = (result: ObservationResult): 'critical' | 'medium' | 'low' => {
  switch (result) {
    case 'fail': return 'critical';
    case 'warning': return 'medium';
    case 'pass': return 'low';
  }
};

export const techniqueRoleLabel = (role: TechniqueRole): string => {
  switch (role) {
    case 'exploitation': return t({ message: 'exploitation', context: 'technique role' });
    case 'primary_impact': return t({ message: 'primary impact', context: 'technique role' });
    case 'secondary_impact': return t({ message: 'secondary impact', context: 'technique role' });
  }
};

export const testedFunctionLabel = (testedFunction: ExpectationFunction): string => {
  switch (testedFunction) {
    case 'prevent': return t({ message: 'Prevention', context: 'tested function' });
    case 'detect': return t({ message: 'Detection', context: 'tested function' });
  }
};

/** The name a source shows under: a person for a hand entry, a deleted connector for one whose connector is gone. */
export const observationSourceName = (source: ObservationSource): string => {
  if (source === 'manual') {
    return t`Added by hand`;
  }
  const slug = observationSourceSlug(source);
  return slug === null ? t`Deleted connector` : reportingSourceName(slug);
};
