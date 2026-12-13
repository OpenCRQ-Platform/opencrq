import { t } from '@lingui/core/macro';
import type { FindingDefinitionKind } from '@app/module/client';

/** The overline of a finding's page, after its definition's type. */
export const findingTypeOverline = (type: FindingDefinitionKind): string => {
  switch (type) {
    case 'vulnerability': return t`Vulnerability finding`;
    case 'misconfiguration': return t`Misconfiguration finding`;
    case 'expectation': return t`Expectation finding`;
    default: return type satisfies never;
  }
};

/** The overline of a unique finding's page, after its definition's type. */
export const uniqueFindingTypeOverline = (type: FindingDefinitionKind): string => {
  switch (type) {
    case 'vulnerability': return t`Unique vulnerability finding`;
    case 'misconfiguration': return t`Unique misconfiguration finding`;
    case 'expectation': return t`Unique expectation finding`;
    default: return type satisfies never;
  }
};
