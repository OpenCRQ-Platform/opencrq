import type { InterestedPartyKind } from '@app/module/client';
import { INTERESTED_PARTY_KINDS } from '@app/module/client';
import { t } from '@lingui/core/macro';

export const interestedPartyKindLabel = (kind: InterestedPartyKind): string => {
  switch (kind) {
    case 'customer': return t`Customer`;
    case 'prospect': return t`Prospect`;
    case 'regulator': return t`Regulator or authority`;
    case 'partner': return t`Partner`;
    case 'supplier': return t`Supplier`;
    case 'shareholder': return t`Shareholder or investor`;
    case 'employee': return t`Employee`;
    case 'insurer': return t`Insurer`;
    case 'other': return t`Other`;
  }
};

export const interestedPartyKindOptions = (): Array<{ label: string, value: InterestedPartyKind }> =>
  INTERESTED_PARTY_KINDS.map((kind) => ({ label: interestedPartyKindLabel(kind), value: kind }));
