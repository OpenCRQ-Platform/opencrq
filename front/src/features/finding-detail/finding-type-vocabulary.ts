import { t } from '@lingui/core/macro';
import type { FindingDefinitionKind } from '@app/module/client';

/** The overline of a finding's page, after its definition's type. */
export const findingTypeOverline = (type: FindingDefinitionKind): string => {
  switch (type) {
    case 'vulnerability': return t`Vulnerability finding`;
    case 'misconfiguration': return t`Misconfiguration finding`;
    case 'attack_simulation': return t`Attack simulation finding`;
    case 'compliance_check': return t`Compliance check finding`;
    default: return type satisfies never;
  }
};

/** The overline of a unique finding's page, after its definition's type. */
export const uniqueFindingTypeOverline = (type: FindingDefinitionKind): string => {
  switch (type) {
    case 'vulnerability': return t`Unique vulnerability finding`;
    case 'misconfiguration': return t`Unique misconfiguration finding`;
    case 'attack_simulation': return t`Unique attack simulation finding`;
    case 'compliance_check': return t`Unique compliance check finding`;
    default: return type satisfies never;
  }
};
