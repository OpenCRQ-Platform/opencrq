import type { DismissalReasonCode, DismissalType, EvidenceHistoryOrigin, EvidenceState } from '@app/module/client';
import type { FindingHistoryEntry } from '../supporting-assets/components/finding-history';

/** A state change of one finding a unique finding groups, with the change of the same finding it followed. */
export interface FindingMemberEvent {
  id: string,
  evidenceId: string,
  assetName: string | null,
  assetDerivedName: string | null,
  stateChangedAt: Date | string,
  observedAt: Date | string | null,
  state: EvidenceState,
  reason: string | null,
  dismissalType: DismissalType | null,
  dismissalReasonCode: DismissalReasonCode | null,
  changedByUserId: string | null,
  changedByUserName: string | null,
  origin: EvidenceHistoryOrigin,
  previous: { state: EvidenceState, origin: EvidenceHistoryOrigin, stateChangedAt: Date | string } | null,
}

/** An event as the finding history reads it, with the change of the same finding it followed. */
export const historyEntriesOf = (event: FindingMemberEvent): { entry: FindingHistoryEntry, previous: FindingHistoryEntry | null } => ({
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
