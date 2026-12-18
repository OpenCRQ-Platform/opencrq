import { describe, expect, it } from 'vitest';
import type { DerivedFindingState, FindingStateRow, HandEntryStanding, SourceStanding } from './finding-state';
import { closingOfUnobservedFinding, deriveFindingRow, deriveFindingState, historyReasonOf, isEntryRow, standingOfObservation } from './finding-state';

const day = (n: number) => new Date(Date.UTC(2026, 0, n));

const exposed = (n: number, reason: string | null = `exposed on ${n}`): SourceStanding =>
  ({ id: `exposed-${n}`, verdictAt: day(n), exposed: true, reporting: true, reason });
const notExposed = (n: number, reason: string | null = `held on ${n}`): SourceStanding =>
  ({ id: `held-${n}`, verdictAt: day(n), exposed: false, reporting: true, reason });
const undecided = (n: number, reason: string | null = `could not tell on ${n}`): SourceStanding =>
  ({ id: `undecided-${n}`, verdictAt: day(n), exposed: null, reporting: true, reason });
const silent = (n: number, lastSaidExposed = false): SourceStanding =>
  ({ id: `silent-${n}`, verdictAt: day(n), exposed: lastSaidExposed, reporting: false, reason: 'stale wording' });

const row = (state: FindingStateRow['state'], origin: FindingStateRow['origin']): FindingStateRow => ({ state, origin });

const RETIRED = 'No longer reported by OpenAEV';

const derive = (latest: FindingStateRow | null, sources: Array<SourceStanding>, handedBackAt: Date | null = null) =>
  deriveFindingState({ sources, latest, handedBackAt, retirementReason: RETIRED });

const toExposed = (n: number): DerivedFindingState =>
  ({ state: 'applicable', origin: 'exposed', observedAt: day(n), reason: `exposed on ${n}` });
const toNotExposed = (n: number): DerivedFindingState =>
  ({ state: 'dismissed', origin: 'not_exposed', observedAt: day(n), reason: `held on ${n}` });
const toUndetermined = (n: number, reason = `could not tell on ${n}`): DerivedFindingState =>
  ({ state: 'dismissed', origin: 'undetermined', observedAt: day(n), reason });
const toNoLongerReported = (n: number): DerivedFindingState =>
  ({ state: 'dismissed', origin: 'no_longer_reported', observedAt: day(n), reason: RETIRED });

describe('deriveFindingState', () => {
  describe('one source per finding', () => {
    it.each<[string, FindingStateRow | null, Array<SourceStanding>, DerivedFindingState | null]>([
      ['opens a new finding a test reports exposed', null, [exposed(1)], toExposed(1)],
      ['opens a new finding a test reports not exposed as not exposed', null, [notExposed(1)], toNotExposed(1)],
      ['writes nothing while an exposed finding stays exposed', row('applicable', 'exposed'), [exposed(3)], null],
      ['closes an exposed finding a test reports not exposed', row('applicable', 'exposed'), [notExposed(3)], toNotExposed(3)],
      ['writes nothing while a not exposed finding stays so', row('dismissed', 'not_exposed'), [notExposed(3)], null],
      ['reopens a not exposed finding a test reports exposed', row('dismissed', 'not_exposed'), [exposed(3)], toExposed(3)],
      ['retires an exposed finding no source reports any more', row('applicable', 'exposed'), [silent(5)], toNoLongerReported(5)],
      ['retires a not exposed finding no source reports any more, though its state agrees', row('dismissed', 'not_exposed'), [silent(5)], toNoLongerReported(5)],
      ['writes nothing while a retired finding stays unreported', row('dismissed', 'no_longer_reported'), [silent(6)], null],
      ['reopens a retired finding reported exposed again', row('dismissed', 'no_longer_reported'), [exposed(7)], toExposed(7)],
      ['reads a retired finding reported not exposed again as tested', row('dismissed', 'no_longer_reported'), [notExposed(7)], toNotExposed(7)],
    ])('%s', (_, latest, sources, expected) => {
      expect(derive(latest, sources)).toEqual(expected);
    });
  });

  describe('sources that disagree', () => {
    it('keeps a finding exposed while any source still reports it exposed, whatever the order', () => {
      expect(derive(row('applicable', 'exposed'), [exposed(1), notExposed(3)])).toBeNull();
      expect(derive(row('applicable', 'exposed'), [notExposed(1), exposed(3)])).toBeNull();
      expect(derive(row('applicable', 'exposed'), [exposed(2), notExposed(2)])).toBeNull();
    });

    it('opens a finding at the first exposed verdict, with its wording', () => {
      expect(derive(null, [exposed(4), exposed(2), notExposed(1)])).toEqual(toExposed(2));
    });

    it('closes a finding once the last exposed source says otherwise, at the last verdict', () => {
      expect(derive(row('applicable', 'exposed'), [notExposed(2), notExposed(4)])).toEqual(toNotExposed(4));
    });

    it('reads a finding as not exposed while one source still reports it and another went silent', () => {
      expect(derive(row('applicable', 'exposed'), [notExposed(2), silent(5)])).toEqual(toNotExposed(2));
    });

    it('closes a finding when its last exposed source goes silent, at that silence, with the wording of the source still reporting', () => {
      expect(derive(row('applicable', 'exposed'), [notExposed(2), silent(5, true)])).toEqual({ ...toNotExposed(5), reason: 'held on 2' });
    });

    it('reads a silent source that last said exposed as no longer exposing the finding', () => {
      expect(derive(row('applicable', 'exposed'), [silent(5, true)])).toEqual(toNoLongerReported(5));
    });

    it.each<[string, FindingStateRow | null, (n: number, reason: string) => SourceStanding]>([
      ['opening', null, exposed],
      ['closing', row('applicable', 'exposed'), notExposed],
    ])('carries the same wording on a tie at %s, whatever the order the sources were read in', (_, latest, source) => {
      const a = { ...source(4, 'wording of a'), id: 'a' };
      const b = { ...source(4, 'wording of b'), id: 'b' };

      expect(derive(latest, [a, b])).toEqual(derive(latest, [b, a]));
    });

    it('keeps a finding exposed by a source while another went silent', () => {
      expect(derive(row('applicable', 'exposed'), [exposed(2), silent(5)])).toBeNull();
    });
  });

  describe('a test that could not tell', () => {
    it.each<[string, FindingStateRow | null, Array<SourceStanding>, DerivedFindingState | null]>([
      ['opens a new finding as undetermined, not exposed', null, [undecided(1)], toUndetermined(1)],
      ['stops an earlier pass from counting', row('dismissed', 'not_exposed'), [undecided(3)], toUndetermined(3)],
      ['closes an exposed finding as undetermined, never as passed', row('applicable', 'exposed'), [undecided(3)], toUndetermined(3)],
      ['writes nothing while an undetermined finding stays so', row('dismissed', 'undetermined'), [undecided(4)], null],
      ['passes an undetermined finding a test reports not exposed', row('dismissed', 'undetermined'), [notExposed(5)], toNotExposed(5)],
      ['keeps a failure over a test that could not tell', null, [undecided(2), exposed(1)], toExposed(1)],
      ['keeps a test that could not tell over a pass', row('dismissed', 'not_exposed'), [notExposed(4), undecided(2)], toUndetermined(4, 'could not tell on 2')],
      ['retires an undetermined finding no source reports any more', row('dismissed', 'undetermined'), [silent(6)], toNoLongerReported(6)],
    ])('%s', (_, latest, sources, expected) => {
      expect(derive(latest, sources)).toEqual(expected);
    });
  });

  describe('a person\'s decision', () => {
    it.each<[string, FindingStateRow]>([
      ['set aside', row('dismissed', 'user')],
      ['marked applicable', row('applicable', 'user')],
    ])('stands against every source while %s', (_, latest) => {
      expect(derive(latest, [exposed(9)])).toBeNull();
      expect(derive(latest, [notExposed(9)])).toBeNull();
      expect(derive(latest, [silent(9)])).toBeNull();
    });
  });

  describe('a handover', () => {
    const handedBackAt = day(10);

    it('keeps the person\'s state until a source speaks after the handover', () => {
      expect(derive(row('dismissed', 'reset'), [exposed(9)], handedBackAt)).toBeNull();
      expect(derive(row('dismissed', 'reset'), [], handedBackAt)).toBeNull();
    });

    it('writes the first verdict after the handover, though it agrees with the person\'s state', () => {
      expect(derive(row('dismissed', 'reset'), [notExposed(11)], handedBackAt)).toEqual(toNotExposed(11));
      expect(derive(row('applicable', 'reset'), [exposed(11)], handedBackAt)).toEqual(toExposed(11));
    });

    it('changes the state when the first verdict after the handover disagrees', () => {
      expect(derive(row('dismissed', 'reset'), [exposed(11)], handedBackAt)).toEqual(toExposed(11));
    });

    it('retires a handed-back finding its source left out after the handover', () => {
      expect(derive(row('applicable', 'reset'), [silent(12)], handedBackAt)).toEqual(toNoLongerReported(12));
    });

    it('hears no verdict from before the handover, even after a later one took the finding over', () => {
      expect(derive(row('dismissed', 'not_exposed'), [exposed(9), notExposed(11)], handedBackAt)).toBeNull();
    });
  });
});

describe('standingOfObservation', () => {
  const observation = { id: 'o', isExposed: true, observedAt: day(4), reason: 'r', campaignName: null };

  it.each<[string, Parameters<typeof standingOfObservation>[0]['status'], 'pass' | 'fail' | 'warning' | null, boolean, boolean, boolean | null]>([
    ['an open defect reports exposed', 'open', null, true, true, true],
    ['a fixed defect reports not exposed', 'fixed', null, false, true, false],
    ['a failing expectation reports exposed', 'open', 'fail', true, true, true],
    ['a passing expectation reports not exposed', 'open', 'pass', false, true, false],
    ['a test that could not tell reports neither', 'open', 'warning', false, true, null],
    ['a withdrawn defect no longer reports, keeping its last verdict', 'withdrawn', null, true, false, true],
    ['an unreported defect no longer reports, keeping its last verdict', 'not_reported', null, true, false, true],
    ['a retired expectation no longer reports, keeping its last verdict', 'retired', 'pass', false, false, false],
  ])('reads %s', (_, status, result, isExposed, reporting, standsExposed) => {
    expect(standingOfObservation({ ...observation, status, result, isExposed })).toEqual({ id: 'o', verdictAt: day(4), reporting, exposed: standsExposed, reason: 'r' });
  });

  it('words its verdict with the campaign it names, for the history line it causes', () => {
    expect(standingOfObservation({ ...observation, status: 'open', result: 'fail', reason: 'Not detected by EDR', campaignName: 'Credential theft' }).reason)
      .toBe('Not detected by EDR in campaign Credential theft');
  });
});

describe('historyReasonOf', () => {
  it('names the campaign after the verdict, and leaves a verdict naming no campaign, a blank name, or no verdict, as it is', () => {
    expect(historyReasonOf('Reported by OpenAEV', 'Weekly run')).toBe('Reported by OpenAEV in campaign Weekly run');
    expect(historyReasonOf('Reported by OpenAEV', null)).toBe('Reported by OpenAEV');
    expect(historyReasonOf('Reported by OpenAEV', '  ')).toBe('Reported by OpenAEV');
    expect(historyReasonOf(null, 'Weekly run')).toBeNull();
  });
});

describe('closingOfUnobservedFinding', () => {
  it('retires a finding left with no observation, dated now', () => {
    expect(closingOfUnobservedFinding(row('applicable', 'exposed'), null, day(9), RETIRED)).toEqual(toNoLongerReported(9));
    expect(closingOfUnobservedFinding(null, null, day(9), RETIRED)).toEqual(toNoLongerReported(9));
  });

  it('leaves a person\'s decision, a finding a person handed back and a finding already retired as they are', () => {
    expect(closingOfUnobservedFinding(row('applicable', 'user'), null, day(9), RETIRED)).toBeNull();
    expect(closingOfUnobservedFinding(row('applicable', 'reset'), day(8), day(9), RETIRED)).toBeNull();
    expect(closingOfUnobservedFinding(row('dismissed', 'no_longer_reported'), null, day(9), RETIRED)).toBeNull();
  });
});

describe('isEntryRow', () => {
  it('reads an entered row as an entry, and a person\'s row as one only when it is the applicable first row of a finding entered by hand', () => {
    expect(isEntryRow(row('applicable', 'entered'), false, false)).toBe(true);
    expect(isEntryRow(row('applicable', 'user'), true, true)).toBe(true);
    expect(isEntryRow(row('applicable', 'user'), false, true)).toBe(false);
    expect(isEntryRow(row('applicable', 'user'), true, false)).toBe(false);
    expect(isEntryRow(row('dismissed', 'user'), true, true)).toBe(false);
    expect(isEntryRow(row('applicable', 'exposed'), true, true)).toBe(false);
  });
});

describe('deriveFindingRow', () => {
  const ALICE = 'alice';
  const open = (by = ALICE): HandEntryStanding => ({ open: true, by });
  const CLOSED: HandEntryStanding = { open: false, by: ALICE };
  const toEntered = (by = ALICE): DerivedFindingState =>
    ({ state: 'applicable', origin: 'entered', observedAt: day(20), reason: null, changedByUserId: by });
  const deriveRow = (params: {
    latest: FindingStateRow | null,
    sources?: Array<SourceStanding>,
    handEntry: HandEntryStanding | null,
    latestIsFirstRow?: boolean,
    handedBackAt?: Date,
  }) =>
    deriveFindingRow({
      sources: params.sources ?? [],
      latest: params.latest,
      latestIsFirstRow: params.latestIsFirstRow ?? false,
      handEntry: params.handEntry,
      handedBackAt: params.handedBackAt ?? null,
      retirementReason: RETIRED,
      now: day(20),
    });

  it('opens a new finding a person enters as entered by them', () => {
    expect(deriveRow({ latest: null, handEntry: open() })).toEqual(toEntered());
  });

  it('writes an entered row on a finding a source reports open, its state unchanged', () => {
    expect(deriveRow({ latest: row('applicable', 'exposed'), sources: [exposed(1)], handEntry: open() })).toEqual(toEntered());
  });

  it('makes a finding its source reports fixed, or no source reports any more, applicable', () => {
    expect(deriveRow({ latest: row('dismissed', 'not_exposed'), sources: [notExposed(1)], handEntry: open() })).toEqual(toEntered());
    expect(deriveRow({ latest: row('dismissed', 'no_longer_reported'), sources: [silent(1)], handEntry: open() })).toEqual(toEntered());
  });

  it('writes nothing for an entry repeated while it is open', () => {
    expect(deriveRow({ latest: row('applicable', 'entered'), handEntry: open('bob') })).toBeNull();
  });

  it('holds an open entry against a source that reports the finding fixed or stops reporting it', () => {
    expect(deriveRow({ latest: row('applicable', 'entered'), sources: [notExposed(3)], handEntry: open() })).toBeNull();
    expect(deriveRow({ latest: row('applicable', 'entered'), sources: [silent(3)], handEntry: open() })).toBeNull();
  });

  it('dates an entry when it is written, so the state it opens is dated by its line', () => {
    expect(deriveRow({ latest: null, handEntry: open() })?.observedAt).toEqual(day(20));
  });

  it('gives the state its sources last said once an entry made after a handover closes, the handover being superseded', () => {
    expect(deriveRow({ latest: row('applicable', 'entered'), sources: [notExposed(2)], handEntry: CLOSED, handedBackAt: day(3) })).toEqual(toNotExposed(2));
    expect(deriveRow({ latest: row('applicable', 'entered'), handEntry: CLOSED, handedBackAt: day(3) }))
      .toEqual({ state: 'dismissed', origin: 'no_longer_reported', observedAt: day(20), reason: RETIRED });
  });

  it('writes an entered row on a handed-back finding whose entry is open, whatever its source then says', () => {
    expect(deriveRow({ latest: row('dismissed', 'reset'), sources: [notExposed(4)], handEntry: open(), handedBackAt: day(3) })).toEqual(toEntered());
  });

  it('reopens a closed entry under its new author', () => {
    expect(deriveRow({ latest: row('dismissed', 'no_longer_reported'), handEntry: open('bob') })).toEqual(toEntered('bob'));
  });

  it('closes a finding only an entry held as no longer reported, naming no one', () => {
    expect(deriveRow({ latest: row('applicable', 'entered'), handEntry: CLOSED }))
      .toEqual({ state: 'dismissed', origin: 'no_longer_reported', observedAt: day(20), reason: RETIRED });
  });

  it('leaves a finding a source also reports to the state its source gives once the entry closes', () => {
    expect(deriveRow({ latest: row('applicable', 'entered'), sources: [exposed(1)], handEntry: CLOSED })).toEqual(toExposed(1));
    expect(deriveRow({ latest: row('applicable', 'entered'), sources: [notExposed(2)], handEntry: CLOSED })).toEqual(toNotExposed(2));
  });

  it.each<[string, FindingStateRow]>([
    ['accepted or set aside', row('dismissed', 'user')],
    ['marked applicable', row('applicable', 'user')],
  ])('keeps a decision while %s, whether the entry opens, repeats or closes', (_, latest) => {
    expect(deriveRow({ latest, handEntry: open() })).toBeNull();
    expect(deriveRow({ latest, sources: [exposed(1)], handEntry: open() })).toBeNull();
    expect(deriveRow({ latest, handEntry: CLOSED })).toBeNull();
    expect(deriveRow({ latest, sources: [notExposed(1)], handEntry: CLOSED })).toBeNull();
  });

  describe('an entry stored as a person\'s first row', () => {
    const storedEntry = row('applicable', 'user');

    it('holds the finding as an entry while it is open', () => {
      expect(deriveRow({ latest: storedEntry, latestIsFirstRow: true, sources: [notExposed(3)], handEntry: open() })).toBeNull();
    });

    it('reads as resolved once closed, whether no source or a silent one is left', () => {
      expect(deriveRow({ latest: storedEntry, latestIsFirstRow: true, handEntry: CLOSED }))
        .toEqual({ state: 'dismissed', origin: 'no_longer_reported', observedAt: day(20), reason: RETIRED });
      expect(deriveRow({ latest: storedEntry, latestIsFirstRow: true, sources: [silent(2)], handEntry: CLOSED })).toEqual(toNoLongerReported(2));
    });

    it('reads as a decision when it sets the finding aside, entry or not', () => {
      expect(deriveRow({ latest: row('dismissed', 'user'), latestIsFirstRow: true, handEntry: CLOSED })).toBeNull();
      expect(deriveRow({ latest: row('dismissed', 'user'), latestIsFirstRow: true, sources: [exposed(4)], handEntry: open() })).toBeNull();
    });

    it('reads as a decision on a finding holding no observation entered by hand', () => {
      expect(deriveRow({ latest: storedEntry, latestIsFirstRow: true, sources: [silent(2)], handEntry: null })).toBeNull();
    });
  });
});
