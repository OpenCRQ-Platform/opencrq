import type { FindingListState } from '@app/module/client';
import { parseFindingListStates } from '../../../../utils/finding-list-state-utils';

/** What both lists of a control's Findings tab narrow on, as their procedures take it. */
export interface ControlFindingsQueryInput {
  capabilityId: string,
  countsAgainst: string | null,
  states: Array<FindingListState>,
  search: string | null,
  organizationId: string | null,
}

/** A `countsAgainst` naming neither the control nor one of its layers, a link outliving a layer, lists them all. */
export const controlFindingsQueryInput = (
  control: { id: string, layers: ReadonlyArray<{ id: string }> },
  filters: { search: string, state: string, countsAgainst?: string },
  organizationId: string | undefined,
): ControlFindingsQueryInput => {
  const search = filters.search.trim();
  const memberIds = [control.id, ...control.layers.map((layer) => layer.id)];
  return {
    capabilityId: control.id,
    countsAgainst: filters.countsAgainst !== undefined && memberIds.includes(filters.countsAgainst) ? filters.countsAgainst : null,
    states: parseFindingListStates(filters.state),
    search: search === '' ? null : search,
    organizationId: organizationId ?? null,
  };
};

/** How many findings stand in the checked states. */
export const listedTotal = (counts: Record<FindingListState, number>, states: ReadonlyArray<FindingListState>): number =>
  states.reduce((total, state) => total + counts[state], 0);
