import type { FindingDefinitionKind, FindingListState } from '@app/module/client';
import { FINDING_LIST_STATES } from '@app/module/client';
import { z } from 'zod';

export const DEFAULT_FINDING_LIST_STATES = 'applicable';

const isFindingListState = (value: string): value is FindingListState =>
  FINDING_LIST_STATES.some((state) => state === value);

/** The single states an address carried before the list states split the dismissed one. */
const LEGACY_STATES: Record<string, ReadonlyArray<FindingListState>> = {
  all: FINDING_LIST_STATES,
  dismissed: ['passed', 'resolved', 'set_aside'],
};

/** The states a `state` param names, in the order the menu lists them; never empty, since the filter never empties. */
export const parseFindingListStates = (value: string): Array<FindingListState> => {
  const named = new Set(value.split(',').flatMap((token) => {
    const trimmed = token.trim();
    return LEGACY_STATES[trimmed] ?? (isFindingListState(trimmed) ? [trimmed] : []);
  }));
  const states = FINDING_LIST_STATES.filter((state) => named.has(state));
  return states.length === 0 ? [DEFAULT_FINDING_LIST_STATES] : states;
};

export const formatFindingListStates = (states: ReadonlyArray<FindingListState>): string =>
  parseFindingListStates(states.join(',')).join(',');

/**
 * Checks or unchecks one state. Unchecking the last one checked leaves it checked: a list filtered
 * on no state would always be empty.
 */
export const toggleFindingListState = (states: ReadonlyArray<FindingListState>, state: FindingListState): Array<FindingListState> => {
  const next = states.includes(state) ? states.filter((candidate) => candidate !== state) : [...states, state];
  return next.length === 0 ? [...states] : parseFindingListStates(next.join(','));
};

/**
 * The `state` param as a comma list in the menu's order, so equal selections are equal strings and the
 * default strips from the address. Any value it cannot read is the default, never a throw.
 */
export const findingListStatesParam = z.coerce.string()
  .transform((value) => parseFindingListStates(value).join(','))
  .catch(DEFAULT_FINDING_LIST_STATES)
  .default(DEFAULT_FINDING_LIST_STATES);

/** Whether a finding of this type can pass: a test that holds is the only cause that reads Passed. */
export const typeCanPass = (type: FindingDefinitionKind | 'all'): boolean => type === 'all' || type === 'expectation';

/** The states a type can stand in: Passed leaves with a type that cannot pass, and the default fills an emptied selection. */
export const findingListStatesForType = (states: ReadonlyArray<FindingListState>, type: FindingDefinitionKind | 'all'): Array<FindingListState> =>
  (typeCanPass(type) ? [...states] : parseFindingListStates(states.filter((state) => state !== 'passed').join(',')));
