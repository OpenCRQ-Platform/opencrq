import { i18n } from '@lingui/core';
import { beforeAll, describe, expect, it } from 'vitest';
import type { FindingHistoryEntry } from '../supporting-assets/components/finding-history';
import type { FlawKind } from './dismissal-vocabulary';
import { describeHistoryRow } from '../supporting-assets/components/finding-history';
import { stateDurationLabel } from '../finding-score/ui/red-duration';
import { applicableStateLabel, dismissedStateFilterLabel, dismissedStateLabel, findingListStateFilterLabel, findingListStateLabel } from './dismissal-vocabulary';
import { checkRefFlawKind } from './misconfiguration-vocabulary';

type UnmarkedEntry = Omit<FindingHistoryEntry, 'isEntry'> & { isEntry?: boolean };

const marked = (entry: UnmarkedEntry): FindingHistoryEntry => ({ ...entry, isEntry: entry.isEntry ?? false });
const getHistoryTitle = (entry: UnmarkedEntry, previousEntry: UnmarkedEntry | null, kind: FlawKind) =>
  describeHistoryRow(marked(entry), previousEntry === null ? null : marked(previousEntry), { kind, connectorName: 'OpenAEV', enteredBefore: false }).title;
const getHistoryTestedAt = (entry: UnmarkedEntry) => describeHistoryRow(marked(entry), null, { kind: 'technique', connectorName: 'OpenAEV', enteredBefore: false }).testedAt;

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

describe('dismissedStateLabel', () => {
  it('reads a finding no source reports any more as resolved, on either kind of finding', () => {
    expect(dismissedStateLabel({ kind: 'cve', origin: 'no_longer_reported', dismissalType: null })).toBe('Resolved');
    expect(dismissedStateLabel({ kind: 'technique', origin: 'no_longer_reported', dismissalType: null })).toBe('Resolved');
  });

  it('reads a technique test that held as passed, and a CVE as resolved', () => {
    expect(dismissedStateLabel({ kind: 'technique', origin: 'not_exposed', dismissalType: null })).toBe('Passed');
    expect(dismissedStateLabel({ kind: 'cve', origin: 'not_exposed', dismissalType: null })).toBe('Resolved');
  });

  it('reads a compliance check that held as passed, and a weakness its source fixed as resolved', () => {
    expect(dismissedStateLabel({ kind: checkRefFlawKind({ checkName: 'tls 1.3 supported' }), origin: 'not_exposed', dismissalType: null })).toBe('Passed');
    expect(dismissedStateLabel({ kind: checkRefFlawKind({ check: 'reported-weakness', kind: 'reported_weakness', detail: 'x' }), origin: 'not_exposed', dismissalType: null })).toBe('Resolved');
    expect(dismissedStateLabel({ kind: checkRefFlawKind({ check: 'reported-weakness', kind: 'reported_weakness', detail: 'x' }), origin: 'not_exposed', dismissalType: null })).toBe('Resolved');
    expect(dismissedStateLabel({ kind: checkRefFlawKind({ check: 'tls-pqc', kind: 'unrecognised_line', detail: null }), origin: 'not_exposed', dismissalType: null })).toBe('Resolved');
  });

  it('keeps a person\'s decision set aside, by the type it was filed under', () => {
    expect(dismissedStateLabel({ kind: 'cve', origin: 'user', dismissalType: 'risk_accepted' })).toBe('Risk accepted');
    expect(dismissedStateLabel({ kind: 'cve', origin: 'user', dismissalType: null })).toBe('Set aside');
  });

  it('reads a decision handed back to the connector as the person\'s until a sync rewrites it', () => {
    expect(dismissedStateLabel({ kind: 'cve', origin: 'reset', dismissalType: null })).toBe('Set aside');
  });
});

describe('findingListStateLabel', () => {
  const STATES = ['applicable', 'passed', 'resolved', 'set_aside'] as const;

  it('reads a failing expectation as failed, and a failing defect as applicable', () => {
    expect(STATES.map((state) => findingListStateLabel(state, 'attack_simulation'))).toEqual(['Failed', 'Passed', 'Resolved', 'Set aside']);
    expect(STATES.map((state) => findingListStateLabel(state, 'vulnerability'))).toEqual(['Applicable', 'Passed', 'Resolved', 'Set aside']);
    expect(STATES.map((state) => findingListStateLabel(state, 'misconfiguration'))).toEqual(['Applicable', 'Passed', 'Resolved', 'Set aside']);
  });

  it('reads an undetermined test as undetermined, to check', () => {
    expect(findingListStateLabel('undetermined', 'attack_simulation')).toBe('Undetermined, to check');
    expect(dismissedStateLabel({ kind: 'technique', origin: 'undetermined' })).toBe('Undetermined, to check');
  });

  it('reads a technique test or a tls-pqc check as an expectation, a CVE as a defect', () => {
    expect(applicableStateLabel('technique')).toBe('Failed');
    expect(applicableStateLabel('cve')).toBe('Applicable');
  });
});

describe('findingListStateFilterLabel', () => {
  it('words the first state after the type the list shows, both words under every type', () => {
    expect(findingListStateFilterLabel('applicable', 'attack_simulation')).toBe('Failed');
    expect(findingListStateFilterLabel('applicable', 'vulnerability')).toBe('Applicable');
    expect(findingListStateFilterLabel('applicable', 'misconfiguration')).toBe('Applicable');
    expect(findingListStateFilterLabel('applicable', 'all')).toBe('Applicable or failed');
    expect(findingListStateFilterLabel('passed', 'all')).toBe('Passed');
  });
});

describe('dismissedStateFilterLabel', () => {
  it('names every cause a technique list can hold, a retirement included', () => {
    expect(dismissedStateFilterLabel('cve')).toBe('Set aside or resolved');
    expect(dismissedStateFilterLabel('technique')).toBe('Set aside, resolved, passed or undetermined');
  });
});

describe('describeHistoryRow: title', () => {
  const row = { id: 'h', stateChangedAt: '2026-06-01T00:00:00Z', reason: null, changedByUserId: null, changedByUserName: null };
  const exposed = { ...row, id: 'h0', state: 'applicable', origin: 'exposed' as const };

  it('words a technique test that held as not exposed', () => {
    expect(getHistoryTitle({ ...row, state: 'dismissed', origin: 'not_exposed' }, exposed, 'technique')).toBe('State changed to not exposed.');
    expect(getHistoryTitle({ ...row, state: 'dismissed', origin: 'not_exposed' }, null, 'technique')).toBe('Finding reported as not exposed.');
  });

  it('words a finding no connector reports any more apart from one whose test held', () => {
    expect(getHistoryTitle({ ...row, state: 'dismissed', origin: 'no_longer_reported' }, exposed, 'technique')).toBe('No longer reported by any connector.');
  });

  it('words a sync confirming the state a person handed back as a confirmation, not as a change', () => {
    const resetTo = (state: string) => ({ ...row, id: 'h1', state, origin: 'reset' as const });

    expect(getHistoryTitle({ ...row, state: 'applicable', origin: 'exposed' }, resetTo('applicable'), 'technique')).toBe('Connector confirmed the state (failed).');
    expect(getHistoryTitle({ ...row, state: 'applicable', origin: 'exposed' }, resetTo('applicable'), 'cve')).toBe('Connector confirmed the state (applicable).');
    expect(getHistoryTitle({ ...row, state: 'dismissed', origin: 'not_exposed' }, resetTo('dismissed'), 'technique')).toBe('Connector confirmed the state (not exposed).');
    expect(getHistoryTitle({ ...row, state: 'dismissed', origin: 'not_exposed' }, resetTo('dismissed'), 'cve')).toBe('Connector confirmed the state (no longer reported).');
  });

  it('words a technique tested again after its retirement as a change of cause, a CVE reported again as a confirmation', () => {
    const retired = { ...row, id: 'h1', state: 'dismissed', origin: 'no_longer_reported' as const };

    expect(getHistoryTitle({ ...row, state: 'dismissed', origin: 'not_exposed' }, retired, 'technique')).toBe('State changed to not exposed.');
    expect(getHistoryTitle({ ...row, state: 'dismissed', origin: 'not_exposed' }, retired, 'cve')).toBe('Connector confirmed the state (no longer reported).');
    expect(getHistoryTitle({ ...row, state: 'applicable', origin: 'exposed' }, retired, 'technique')).toBe('State changed to failed.');
    expect(getHistoryTitle({ ...row, state: 'applicable', origin: 'exposed' }, retired, 'cve')).toBe('State changed to applicable.');
  });

  it('words a retirement after a handover as no longer reported, since no connector confirmed anything', () => {
    const resetTo = { ...row, id: 'h1', state: 'dismissed', origin: 'reset' as const };

    expect(getHistoryTitle({ ...row, state: 'dismissed', origin: 'no_longer_reported' }, resetTo, 'cve')).toBe('No longer reported by any connector.');
    expect(getHistoryTitle({ ...row, state: 'dismissed', origin: 'no_longer_reported' }, resetTo, 'technique')).toBe('No longer reported by any connector.');
  });

  it('words a person\'s first row as the entry it was stored for, and the later ones as their decisions', () => {
    expect(getHistoryTitle({ ...row, state: 'applicable', origin: 'user', isEntry: true }, null, 'cve')).toBe('Finding entered by hand.');
    expect(getHistoryTitle({ ...row, state: 'applicable', origin: 'user' }, null, 'cve')).toBe('State changed to applicable by user.');
    expect(getHistoryTitle({ ...row, state: 'applicable', origin: 'user' }, { ...exposed, state: 'dismissed', origin: 'not_exposed' }, 'cve')).toBe('State changed to applicable by user.');
    expect(getHistoryTitle({ ...row, state: 'dismissed', origin: 'user', dismissalType: 'risk_accepted', dismissalReasonCode: 'wont_fix' }, exposed, 'cve')).toBe('Set aside as Risk accepted: Won\'t fix.');
  });

  it('words a failing expectation as failed, from its first report to a person\'s decisions', () => {
    expect(getHistoryTitle({ ...row, state: 'applicable', origin: 'exposed' }, null, 'technique')).toBe('Finding reported as failed.');
    expect(getHistoryTitle({ ...row, state: 'applicable', origin: 'exposed' }, null, 'cve')).toBe('Finding reported as applicable.');
    expect(getHistoryTitle({ ...row, state: 'applicable', origin: 'user' }, { ...exposed, state: 'dismissed', origin: 'not_exposed' }, 'technique')).toBe('State changed to failed by user.');
    expect(getHistoryTitle({ ...row, state: 'dismissed', origin: 'user' }, exposed, 'technique')).toBe('Finding set aside by user.');
  });
});

describe('describeHistoryRow: test date', () => {
  const row = { id: 'h', state: 'applicable', reason: null, changedByUserId: null, changedByUserName: null, origin: 'exposed' as const };

  it('dates a result delivered on a later day by its test', () => {
    expect(getHistoryTestedAt({ ...row, stateChangedAt: '2026-06-03T10:00:00Z', observedAt: '2026-06-01T10:00:00Z' })).toEqual(new Date('2026-06-01T10:00:00Z'));
  });

  it('adds nothing to a row learned the day its test ran, nor to one no test caused', () => {
    expect(getHistoryTestedAt({ ...row, stateChangedAt: '2026-06-01T12:00:00Z', observedAt: '2026-06-01T10:00:00Z' })).toBeNull();
    expect(getHistoryTestedAt({ ...row, origin: 'user', stateChangedAt: '2026-06-03T10:00:00Z', observedAt: null })).toBeNull();
    expect(getHistoryTestedAt({ ...row, state: 'dismissed', origin: 'no_longer_reported', stateChangedAt: '2026-06-03T10:00:00Z', observedAt: '2026-06-01T10:00:00Z' })).toBeNull();
  });
});

describe('stateDurationLabel', () => {
  const now = new Date('2026-06-04T00:00:00Z');

  it('dates a sync dismissal in the words of its cause', () => {
    const at = '2026-06-01T00:00:00Z';

    expect(stateDurationLabel('dismissed', at, { kind: 'cve', latest: { origin: 'no_longer_reported', enteredAt: at } }, now)).toBe('Not reported for 3 days');
    expect(stateDurationLabel('dismissed', at, { kind: 'technique', latest: { origin: 'no_longer_reported', enteredAt: at } }, now)).toBe('Not reported for 3 days');
    expect(stateDurationLabel('dismissed', at, { kind: 'technique', latest: { origin: 'not_exposed', enteredAt: at } }, now)).toBe('Not exposed for 3 days');
    expect(stateDurationLabel('dismissed', at, { kind: 'cve', latest: { origin: 'user', enteredAt: at } }, now)).toBe('Set aside 3 days ago');
  });

  it('dates a sync confirming a handed-back dismissal from its own row, not from the person\'s', () => {
    expect(stateDurationLabel('dismissed', '2026-05-05T00:00:00Z', { kind: 'cve', latest: { origin: 'no_longer_reported', enteredAt: '2026-06-03T00:00:00Z' } }, now)).toBe('Not reported for 1 day');
  });

  it('dates a handed-back dismissal no connector confirmed yet from the person\'s', () => {
    expect(stateDurationLabel('dismissed', '2026-05-05T00:00:00Z', { kind: 'cve', latest: { origin: 'reset', enteredAt: '2026-06-03T00:00:00Z' } }, now)).toBe('Set aside 30 days ago');
  });
});
