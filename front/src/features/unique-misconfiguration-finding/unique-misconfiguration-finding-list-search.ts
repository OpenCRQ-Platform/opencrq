import { z } from 'zod';
import { EVIDENCE_STATE_FILTERS } from '../../utils/evidence-state-utils';

export const MISCONFIGURATION_OPERATOR_FILTERS = ['all', 'tenant', 'third-party'] as const;

export type MisconfigurationOperatorFilter = (typeof MISCONFIGURATION_OPERATOR_FILTERS)[number];

export const isMisconfigurationOperatorFilter = (value: string): value is MisconfigurationOperatorFilter =>
  (MISCONFIGURATION_OPERATOR_FILTERS as ReadonlyArray<string>).includes(value);

export const UNIQUE_MISCONFIGURATION_ASSETS_LIST_SEARCH_DEFAULTS = { state: 'applicable', operatedBy: 'all' } as const;

export const uniqueMisconfigurationAssetsListSearchSchema = z.object({
  state: z.enum(EVIDENCE_STATE_FILTERS).catch('applicable').default('applicable'),
  operatedBy: z.enum(MISCONFIGURATION_OPERATOR_FILTERS).catch('all').default('all'),
});
