import type { SecurityNeedLevel } from '@app/module/client';
import { compareText, includesFolded } from '@app/utils/text-fold';
import type { DependencyGraphView } from './graph-view-options';

/** A failing asset once named: a primary asset, or a supporting asset, which fails through the primary assets it supports. */
export interface FailingSource {
  id: string,
  name: string,
  kind: 'primary' | 'supporting',
}

/** An entry of the picker: a failing source and the level that tells the assets of a long list apart. */
export interface FailingOption extends FailingSource {
  level: SecurityNeedLevel | null,
}

/** The picker draws this many rows at most: a longer list asks for a narrower search. */
export const PICKER_ROW_CAP = 100;

/** The ids of `current` then those of `ids` it lacks, in order, at most `limit` of them. */
export const failingWith = (current: ReadonlyArray<string>, ids: ReadonlyArray<string>, limit: number): Array<string> =>
  [...new Set([...current, ...ids])].slice(0, limit);

export const failingWithout = (current: ReadonlyArray<string>, id: string): Array<string> => current.filter((candidate) => candidate !== id);

/** Takes `id` out when it fails, puts it in when there is room; the same list when it fails and the limit is reached. */
export const failingToggled = (current: ReadonlyArray<string>, id: string, limit: number): Array<string> =>
  current.includes(id) ? failingWithout(current, id) : failingWith(current, [id], limit);

/** The assets failing on a page: the address's, else the page's own asset. */
export const scenarioFailing = (fromAddress: ReadonlyArray<string>, pageAssetId: string | undefined): Array<string> => {
  if (fromAddress.length > 0) {
    return [...fromAddress];
  }
  return pageAssetId === undefined ? [] : [pageAssetId];
};

/** Where ending a scenario goes back to: the view it was reached from, never the blast radius itself. */
export const viewAfterLeaving = (previous: DependencyGraphView | null): Exclude<DependencyGraphView, 'blast'> =>
  previous === null || previous === 'blast' ? 'columns' : previous;

/** The chips of the scenario line: the first ones named, the rest behind a count. */
export const splitFailingChips = <T>(chips: ReadonlyArray<T>, shown = 3): { shown: Array<T>, more: Array<T> } => ({
  shown: chips.slice(0, shown),
  more: chips.slice(shown),
});

/**
 * The ids named, resolved to what they are: a primary asset of the scope first, else a supporting asset.
 * An id no list holds is dropped once the supporting assets are loaded, kept unnamed until then.
 */
export const resolveFailingSources = (
  ids: ReadonlyArray<string>,
  primaryNames: ReadonlyMap<string, string>,
  supportingNames: ReadonlyMap<string, string>,
  supportingLoaded: boolean,
  limit: number,
): Array<FailingSource> => [...new Set(ids)].flatMap((id): Array<FailingSource> => {
  const primaryName = primaryNames.get(id);
  if (primaryName !== undefined) {
    return [{ id, name: primaryName, kind: 'primary' }];
  }
  const supportingName = supportingNames.get(id);
  return supportingName === undefined && supportingLoaded ? [] : [{ id, name: supportingName ?? '', kind: 'supporting' }];
}).slice(0, limit);

/** The options a search keeps, by name and without regard to accents or case, in name order, and how many the cap left out. */
export const searchFailingOptions = <T extends Pick<FailingOption, 'name'>>(
  options: ReadonlyArray<T>,
  search: string,
  cap = PICKER_ROW_CAP,
): { rows: Array<T>, hiddenCount: number } => {
  const trimmed = search.trim();
  const kept = options.filter((option) => trimmed === '' || includesFolded(option.name, trimmed)).sort((first, second) => compareText(first.name, second.name));
  return { rows: kept.slice(0, cap), hiddenCount: Math.max(0, kept.length - cap) };
};
