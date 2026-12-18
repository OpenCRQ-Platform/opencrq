import { i18n } from '@lingui/core';
import type { EvidenceHistoryOrigin } from '@app/module/client';
import { beforeAll, describe, expect, it } from 'vitest';
import { describeHistoryRow } from '../supporting-assets/components/finding-history';
import { causeFacts, dismissalCause, enteredBefore, historyRowCause, latestIsDecision } from './finding-cause-utils';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

describe('causeFacts', () => {
  it.each<[EvidenceHistoryOrigin, string]>([
    ['exposed', 'sync test'],
    ['not_exposed', 'sync test'],
    ['no_longer_reported', 'sync retirement'],
    ['user', 'decision'],
    ['reset', 'handover'],
    ['entered', 'entry'],
  ])('reads %s as a %s', (origin, expected) => {
    const facts = causeFacts(origin);
    const read = [
      facts.bySync && 'sync',
      facts.byTest && 'test',
      facts.retirement && 'retirement',
      facts.decision && 'decision',
      facts.handover && 'handover',
      facts.entry && 'entry',
    ].filter(Boolean).join(' ');

    expect(read).toBe(expected);
  });
});

describe('dismissalCause', () => {
  it('reads a CVE a test held as no longer reported, a technique as not exposed, and no history as set aside', () => {
    expect(dismissalCause('cve', 'not_exposed')).toBe('no_longer_reported');
    expect(dismissalCause('technique', 'not_exposed')).toBe('not_exposed');
    expect(dismissalCause('technique', 'no_longer_reported')).toBe('no_longer_reported');
    expect(dismissalCause('technique', 'reset')).toBe('set_aside');
    expect(dismissalCause('cve', null)).toBe('set_aside');
  });

  it('reads a technique whose test could not tell as undetermined, and a CVE never', () => {
    expect(dismissalCause('technique', 'undetermined')).toBe('undetermined');
    expect(dismissalCause('cve', 'undetermined')).toBe('no_longer_reported');
  });
});

describe('describeHistoryRow: actor', () => {
  const row = { id: 'h', stateChangedAt: '2026-06-01T00:00:00Z', state: 'dismissed', reason: null, changedByUserId: null, isEntry: false };
  const actorOf = (origin: EvidenceHistoryOrigin, changedByUserName: string | null) =>
    describeHistoryRow({ ...row, origin, changedByUserName }, null, { kind: 'cve', connectorName: 'Microsoft Defender', enteredBefore: false }).actor;

  it('credits a sync row to the connector, whatever author it carries', () => {
    expect(actorOf('no_longer_reported', 'Alice')).toBe('Microsoft Defender');
  });

  it('credits a person\'s row to them, or to a deleted user once their account is gone', () => {
    expect(actorOf('user', 'Alice')).toBe('Alice');
    expect(actorOf('user', null)).toBe('Deleted user');
  });

  it('credits a handover with no recorded initiator to an unknown user', () => {
    expect(actorOf('reset', null)).toBe('Unknown user');
  });
});

describe('historyRowCause', () => {
  it('reads a row the server marks as an entry as one, whatever its stored cause, and any other by its cause', () => {
    expect(historyRowCause({ origin: 'user', isEntry: true })).toBe('entered');
    expect(historyRowCause({ origin: 'user', isEntry: false })).toBe('user');
    expect(historyRowCause({ origin: 'entered', isEntry: true })).toBe('entered');
    expect(historyRowCause({ origin: 'exposed', isEntry: false })).toBe('exposed');
  });
});

describe('latestIsDecision', () => {
  it('reads an entry, old or new, as no decision, and a person\'s other row as one', () => {
    expect(latestIsDecision([{ origin: 'user', isEntry: true }])).toBe(false);
    expect(latestIsDecision([{ origin: 'exposed', isEntry: false }, { origin: 'entered', isEntry: true }])).toBe(false);
    expect(latestIsDecision([{ origin: 'user', isEntry: true }, { origin: 'user', isEntry: false }])).toBe(true);
    expect(latestIsDecision([{ origin: 'user', isEntry: false }])).toBe(true);
    expect(latestIsDecision([])).toBe(false);
  });
});

describe('enteredBefore', () => {
  it('says whether an earlier row is an entry, the row itself left out', () => {
    const history = [{ origin: 'exposed' as const, isEntry: false }, { origin: 'entered' as const, isEntry: true }, { origin: 'entered' as const, isEntry: true }];
    expect([0, 1, 2].map((index) => enteredBefore(history, index))).toEqual([false, false, true]);
  });
});

describe('describeHistoryRow: an entry by hand', () => {
  const entry = { id: 'h', stateChangedAt: '2026-06-01T00:00:00Z', state: 'applicable', reason: null, changedByUserId: 'u', changedByUserName: 'Alice' };
  const exposed = { ...entry, id: 'g', origin: 'exposed' as const, isEntry: false };
  const rowOf = (origin: EvidenceHistoryOrigin, isEntry: boolean, previous: typeof exposed | null, enteredBefore_ = false) =>
    describeHistoryRow({ ...entry, origin, isEntry }, previous, { kind: 'cve', connectorName: 'Microsoft Defender', enteredBefore: enteredBefore_ });

  it('reads an entry stored before entries had their own cause as the entry a new one is', () => {
    expect(rowOf('user', true, null)).toEqual(rowOf('entered', true, null));
    expect(rowOf('entered', true, null).title).toBe('Finding entered by hand.');
    expect(rowOf('entered', true, null).actor).toBe('Alice');
  });

  it('says again only after an earlier entry, not after a source\'s rows', () => {
    expect(rowOf('entered', true, exposed).title).toBe('Finding entered by hand.');
    expect(rowOf('entered', true, exposed, true).title).toBe('Finding entered by hand again.');
  });

  it('reads a person\'s row the server does not mark as an entry as their decision', () => {
    expect(rowOf('user', false, exposed).facts.decision).toBe(true);
    expect(rowOf('user', false, null).facts.decision).toBe(true);
  });
});
