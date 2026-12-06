import { THIRD_PARTY_RELATIONSHIPS } from '@app/module/client';
import type { ThirdPartyRelationship } from '@app/module/client';
import { t } from '@lingui/core/macro';

export const thirdPartyRelationshipLabel = (relationship: ThirdPartyRelationship): string => {
  switch (relationship) {
    case 'provider': return t({ message: 'Provider', context: 'third-party relationship' });
    case 'customer': return t({ message: 'Customer', context: 'third-party relationship' });
    case 'partner': return t({ message: 'Partner', context: 'third-party relationship' });
    case 'subsidiary': return t({ message: 'Subsidiary', context: 'third-party relationship' });
  }
};

export const thirdPartyRelationshipOptions = (): Array<{ value: ThirdPartyRelationship, label: string }> =>
  THIRD_PARTY_RELATIONSHIPS.map((relationship) => ({ value: relationship, label: thirdPartyRelationshipLabel(relationship) }));
