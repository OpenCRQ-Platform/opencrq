import { describe, expect, it } from 'vitest';
import type { FindingMemberEvent } from './finding-member-events-utils';
import { historyEntriesOf } from './finding-member-events-utils';

describe('historyEntriesOf', () => {
  const event: FindingMemberEvent = {
    id: 'e2',
    evidenceId: 'f1',
    assetName: 'Gateway',
    assetDerivedName: null,
    stateChangedAt: '2026-12-01T10:00:00Z',
    observedAt: null,
    state: 'dismissed',
    reason: 'accepted',
    dismissalType: null,
    dismissalReasonCode: null,
    changedByUserId: null,
    changedByUserName: null,
    origin: 'not_exposed',
    isEntry: false,
    enteredBefore: false,
    previous: { state: 'applicable', origin: 'exposed', stateChangedAt: '2026-11-01T10:00:00Z' },
  };

  it('should read an event and the change it followed as two history rows of one finding', () => {
    const { entry, previous } = historyEntriesOf(event);

    expect(entry).toMatchObject({ id: 'e2', state: 'dismissed', origin: 'not_exposed', reason: 'accepted' });
    expect(previous).toMatchObject({ state: 'applicable', origin: 'exposed' });
  });

  it('should read the first report of a finding with nothing before it', () => {
    expect(historyEntriesOf({ ...event, previous: null }).previous).toBeNull();
  });
});
