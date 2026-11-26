import { t } from '@lingui/core/macro';
import type { FocusHopsOption } from '../../components/shared/column-graph-focus-hops-utils';

/** The depth of a focus centred on a requirement: its linked primary assets are the first link. */
export const requirementHopOptions = (): ReadonlyArray<FocusHopsOption> => [
  { value: 1, label: t`Linked assets only`, short: t`Linked` },
  { value: 2, label: t`+1 hop`, short: '+1' },
  { value: 3, label: t`+2`, short: '+2' },
  { value: 'all', label: t`All`, short: t`All` },
];
