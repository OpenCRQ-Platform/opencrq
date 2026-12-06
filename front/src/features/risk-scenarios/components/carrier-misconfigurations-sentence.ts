import { plural } from '@lingui/core/macro';
import type { CarrierMisconfigurationCounts } from '../measured-controls-utils';

export const carrierMisconfigurationsSentence = ({ misconfigurations, thirdParties }: CarrierMisconfigurationCounts): string => {
  const own = misconfigurations === 0
    ? []
    : [plural(misconfigurations, {
      one: '# misconfiguration on your assets carrying its data is to fix first.',
      other: '# misconfigurations on your assets carrying its data are to fix first.',
    })];
  const asked = thirdParties === 0
    ? []
    : [plural(thirdParties, {
      one: '# third party has endpoints carrying it that fail the check.',
      other: '# third parties have endpoints carrying it that fail the check.',
    })];
  return [...own, ...asked].join(' ');
};
