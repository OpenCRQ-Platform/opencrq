import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';
import type { FixGainTotal } from '../finding-detail/misconfiguration-reading-utils';
import type { FindingHistoryEntry } from '../supporting-assets/components/finding-history';

type RouterOutputs = inferRouterOutputs<TRPCRouter>;
export type UniqueMisconfigurationFinding = RouterOutputs['findingScore']['getUniqueMisconfigurationFinding'];
export type MisconfigurationFixLeverRow = RouterOutputs['crqIndicators']['getMisconfigurationFixLevers'][number];
export type UniqueMisconfigurationAsset = RouterOutputs['findingScore']['listUniqueMisconfigurationAssets']['items'][number];
export type UniqueMisconfigurationEvent = RouterOutputs['findingScore']['listUniqueMisconfigurationEvents']['items'][number];

/**
 * What fixing the misconfiguration on every asset carrying it is worth: the sum of the whole levers
 * priced, the tenant's and its third parties', over the scenarios they price, else the one reading
 * the rows agree on, `none` when no row prices a fix at all.
 */
export const fixLeversTotalOf = (rows: ReadonlyArray<Pick<MisconfigurationFixLeverRow, 'id' | 'lever'>>): FixGainTotal => {
  const priced = rows.flatMap((row) => (row.lever.state === 'amount' ? [{ id: row.id, mean: row.lever.mean }] : []));
  if (priced.length > 0) {
    return {
      state: 'amount',
      mean: priced.reduce((sum, row) => sum + row.mean, 0),
      scenarios: new Set(priced.map((row) => row.id)).size,
    };
  }
  const states = new Set(rows.map((row) => row.lever.state));
  if (states.has('zero')) {
    return { state: 'zero' };
  }
  if (states.has('none-failing')) {
    return { state: 'none-failing' };
  }
  return states.has('no-ale') || states.has('not-computed') ? { state: 'not-computed' } : { state: 'none' };
};

/** How many failing assets the row's lever fixes, as its run counted them, else the affected assets of its owner. */
export const failingAssetsOf = (row: Pick<MisconfigurationFixLeverRow, 'lever' | 'affectedAssets'>): number =>
  (row.lever.state === 'amount' || row.lever.state === 'zero' ? row.lever.failingAssets : row.affectedAssets);

/** An event as the finding history reads it, with the change of the same finding it followed. */
export const historyEntriesOf = (event: UniqueMisconfigurationEvent): { entry: FindingHistoryEntry, previous: FindingHistoryEntry | null } => ({
  entry: {
    id: event.id,
    stateChangedAt: event.stateChangedAt,
    observedAt: event.observedAt,
    state: event.state,
    reason: event.reason,
    dismissalType: event.dismissalType,
    dismissalReasonCode: event.dismissalReasonCode,
    changedByUserId: event.changedByUserId,
    changedByUserName: event.changedByUserName,
    origin: event.origin,
  },
  previous: event.previous === null
    ? null
    : {
      id: `${event.id}:previous`,
      stateChangedAt: event.previous.stateChangedAt,
      state: event.previous.state,
      reason: null,
      changedByUserId: null,
      changedByUserName: null,
      origin: event.previous.origin,
    },
});
