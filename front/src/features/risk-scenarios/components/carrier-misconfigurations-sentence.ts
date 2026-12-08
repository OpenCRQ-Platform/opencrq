import { plural } from '@lingui/core/macro';
import type { CarrierMisconfigurationCounts } from '../measured-controls-utils';

export const carrierMisconfigurationsSentence = ({ misconfigurations, suppliers }: CarrierMisconfigurationCounts): string => {
  const own = misconfigurations === 0
    ? []
    : [plural(misconfigurations, {
      one: '# misconfiguration on your assets carrying its data is to fix first.',
      other: '# misconfigurations on your assets carrying its data are to fix first.',
    })];
  const asked = suppliers === 0
    ? []
    : [plural(suppliers, {
      one: '# supplier has endpoints carrying it that fail the check.',
      other: '# suppliers have endpoints carrying it that fail the check.',
    })];
  return [...own, ...asked].join(' ');
};
