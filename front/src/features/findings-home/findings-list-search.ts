import { FINDING_DEFINITION_KIND_VALUES, FINDING_SOURCE_TYPE_PATTERN, FINDINGS_SEARCH_MAX_LENGTH } from '@app/module/client';
import { z } from 'zod';
import { DEFAULT_FINDING_LIST_STATES, findingListStatesForType, findingListStatesParam, formatFindingListStates, parseFindingListStates, urlSearchText } from '../../utils';
import { isVulnerabilityToken } from './vulnerability-filter-utils';

// The applicable and undetermined findings are the list's business default: `stripSearchParams` drops it from
// the address, so the menu entry stays a bare link.
export const FINDINGS_LIST_SEARCH_DEFAULTS = { search: '', state: DEFAULT_FINDING_LIST_STATES, source: 'all', type: 'all', tags: [] as Array<string> } as const;

// Which sources a tenant actually has is data, resolved by `resolveOptionFilter`; a string that
// cannot name a source, by the rule the server validates against, never reaches the list query.
export const findingSourceSearchParam = z.union([z.literal('all'), z.string().regex(FINDING_SOURCE_TYPE_PATTERN)]).catch('all').default('all');

/** The tags a finding must carry one of, held to the server's bounds, which refuse the whole query past them. */
export const findingTagsSearchParam = z.array(z.string().min(1).max(200)).max(50).catch([]).default([]);

// Held to the server's bound, which refuses the whole query past it.
export const findingsSearchParam = urlSearchText.transform((search) => search.slice(0, FINDINGS_SEARCH_MAX_LENGTH));

/** A saved address may name the type `technique` or `expectation`: both read as an attack simulation. */
export const findingTypeSearchParam = z.preprocess(
  (value) => (value === 'technique' || value === 'expectation' ? 'attack_simulation' : value),
  z.enum([...FINDING_DEFINITION_KIND_VALUES, 'all']),
).catch('all').default('all');

export const findingsListSearchSchema = z.object({
  search: findingsSearchParam,
  /** The checked states, as `formatFindingListStates` writes them. */
  state: findingListStatesParam,
  source: findingSourceSearchParam,
  type: findingTypeSearchParam,
  tags: findingTagsSearchParam,
  /** One unique finding, spelled as `parseVulnerabilityToken` reads it. */
  vulnerability: z.string().refine(isVulnerabilityToken).optional().catch(undefined),
}).transform((search) => ({ ...search, state: formatFindingListStates(findingListStatesForType(parseFindingListStates(search.state), search.type)) }));
