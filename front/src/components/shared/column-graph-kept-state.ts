/** What a graph gives back to the reader who left it and returns: the nodes it was centred on and the ones picked. */
export interface KeptGraphState {
  centreIds: ReadonlyArray<string>,
  pickedNodeIds: ReadonlyArray<string>,
}

/** In memory, for the page's life: the graph is mounted again from another view of the same page. */
const kept = new Map<string, KeptGraphState>();

export const keepGraphState = (key: string, state: KeptGraphState): void => {
  if (state.centreIds.length === 0 && state.pickedNodeIds.length === 0) {
    kept.delete(key);
    return;
  }
  kept.set(key, state);
};

export const peekGraphState = (key: string | undefined): KeptGraphState | undefined => (key === undefined ? undefined : kept.get(key));

export const forgetGraphState = (key: string): void => {
  kept.delete(key);
};
