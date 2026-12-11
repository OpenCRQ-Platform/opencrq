import { t } from '@lingui/core/macro';
import type { MisconfigurationKind } from '@app/module/client';
import { formatDate } from '../../utils';
import { assetNameText } from '../../utils/asset-name-utils';
import { misconfigurationDefectLabel } from '../finding-detail/misconfiguration-vocabulary';

export interface RequestedEndpoint {
  name: string | null,
  derivedName: string | null,
  checkedAt: Date | string,
  misconfigurations: ReadonlyArray<{ kind: MisconfigurationKind, port: number | null }>,
}

/**
 * The request to paste in an email to the third party: its failing endpoints, when each was checked and
 * its defects. It carries no figure of the tenant's own risk, which is not the third party's to read.
 */
export const thirdPartyRequestText = (endpoints: ReadonlyArray<RequestedEndpoint>): string => {
  const unnamed = t`Unnamed asset`;
  const lines = endpoints.map((endpoint) => {
    const name = assetNameText(endpoint, unnamed);
    const checkedOn = formatDate(endpoint.checkedAt);
    const defects = endpoint.misconfigurations.length === 0
      ? t`fails the post-quantum TLS check`
      : endpoint.misconfigurations.map((defect) => misconfigurationDefectLabel(defect.kind, defect.port)).join('; ');
    return t`- ${name} (checked on ${checkedOn}): ${defects}`;
  });
  return [
    t`Subject: Post-quantum key exchange on the endpoints you operate for us`,
    '',
    t`Hello,`,
    '',
    t`Our post-quantum TLS checks found that these endpoints you operate for us do not protect their traffic with a hybrid post-quantum key exchange:`,
    '',
    ...lines,
    '',
    t`Traffic recorded on them today could be decrypted once a quantum computer can break classical key exchange. Could you enable a hybrid post-quantum key exchange (ML-KEM) over TLS 1.3 on them, and tell us when it will be in place?`,
    '',
    t`Thank you.`,
  ].join('\n');
};
