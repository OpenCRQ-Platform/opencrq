import { foldText, includesFolded } from '@app/utils/text-fold';

/** Where a node the search reads stands: on screen, hidden by the reader, or drawn but left out by a filter. */
type SearchNodeState = 'drawn' | 'hidden' | 'faded';

export interface SearchCandidate {
  id: string,
  name: string,
  typeLabel: string,
  state: SearchNodeState,
}

export interface SearchMatches {
  /** The matches the reader can see and reach, in the order the candidates were given. */
  drawnIds: ReadonlyArray<string>,
  hiddenCount: number,
  fadedCount: number,
}

export const searchNodes = (candidates: ReadonlyArray<SearchCandidate>, query: string): SearchMatches => {
  const drawnIds: Array<string> = [];
  let hiddenCount = 0;
  let fadedCount = 0;
  if (query.trim() !== '') {
    for (const candidate of candidates) {
      if (!includesFolded(candidate.name, query) && !includesFolded(candidate.typeLabel, query)) {
        continue;
      }
      if (candidate.state === 'hidden') {
        hiddenCount += 1;
      } else if (candidate.state === 'faded') {
        fadedCount += 1;
      } else {
        drawnIds.push(candidate.id);
      }
    }
  }
  return { drawnIds, hiddenCount, fadedCount };
};

/** Whether two texts ask for the same search: Enter on the second one moves on instead of starting over. */
export const isSameSearch = (first: string, second: string): boolean => foldText(first).trim() === foldText(second).trim();

/** The match a press of Enter locates after `located` (`null` before the first), round the end. */
export const nextMatchIndex = (count: number, located: number | null): number =>
  count <= 0 || located === null || located >= count - 1 ? 0 : located + 1;
