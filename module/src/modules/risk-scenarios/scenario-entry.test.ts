import { describe, expect, it } from 'vitest';
import { AttackOutcome_HarvestNowDecryptLater, AttackOutcome_Ransomware } from '../attack-outcomes/data/attack-outcomes-ids';
import { scenarioProposalsOf } from '../attack-outcomes/data/attack-outcomes-seed';
import { deriveSeedId } from '../../seed-ids';
import { assertProposedEntry, entryChanged, entryPathColumns, ScenarioProposalRefusedError } from './scenario-entry';

const TENANT_ID = '01900000-0000-7000-8000-000000000001';

describe('scenarioProposalsOf', () => {
  it('should propose an entry path and a framing for harvest now, decrypt later alone', () => {
    expect(scenarioProposalsOf(TENANT_ID, deriveSeedId(TENANT_ID, AttackOutcome_HarvestNowDecryptLater))).toEqual(['entry_path', 'framing']);
    expect(scenarioProposalsOf(TENANT_ID, deriveSeedId(TENANT_ID, AttackOutcome_Ransomware))).toEqual([]);
  });
});

describe('assertProposedEntry', () => {
  it('should accept the defaults whatever the outcome proposes', () => {
    expect(() => assertProposedEntry([], { entryPath: 'any_initial_access', framing: 'full_chain' })).not.toThrow();
  });

  it('should refuse an entry path or a framing the outcome does not propose', () => {
    expect(() => assertProposedEntry([], { entryPath: 'already_inside' })).toThrow(ScenarioProposalRefusedError);
    expect(() => assertProposedEntry(['entry_path'], { framing: 'access_assumed' })).toThrow(ScenarioProposalRefusedError);
  });

  it('should accept what the outcome proposes', () => {
    expect(() => assertProposedEntry(['entry_path', 'framing'], { entryPath: 'outside_perimeter', framing: 'access_assumed' })).not.toThrow();
  });
});

describe('entryPathColumns', () => {
  it('should write nothing when no entry path is given', () => {
    expect(entryPathColumns(undefined, 'T1566')).toEqual({});
  });

  it('should clear the technique of an entry path that chooses none', () => {
    expect(entryPathColumns('already_inside', 'T1566')).toEqual({ entryPath: 'already_inside', initialAccessTechniqueExternalId: null });
  });

  it('should keep the technique of a chosen initial access', () => {
    expect(entryPathColumns('chosen_initial_access', 'T1566')).toEqual({ entryPath: 'chosen_initial_access', initialAccessTechniqueExternalId: 'T1566' });
  });
});

describe('entryChanged', () => {
  const before = { entryPath: 'any_initial_access', framing: 'full_chain', initialAccessTechniqueExternalId: null } as const;

  it('should see no change in an edit restating the entry or leaving it out', () => {
    expect(entryChanged(before, {})).toBe(false);
    expect(entryChanged(before, before)).toBe(false);
  });

  it('should see a new framing, entry path or technique', () => {
    expect(entryChanged(before, { framing: 'access_assumed' })).toBe(true);
    expect(entryChanged(before, { entryPath: 'already_inside', initialAccessTechniqueExternalId: null })).toBe(true);
    expect(entryChanged({ ...before, entryPath: 'chosen_initial_access', initialAccessTechniqueExternalId: 'T1566' }, { initialAccessTechniqueExternalId: 'T1190' })).toBe(true);
  });
});
