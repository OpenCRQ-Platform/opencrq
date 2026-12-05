import { i18n } from '@lingui/core';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_SCENARIO_ENTRY, scenarioEntryInput, scenarioEntrySchema } from './scenario-entry-utils';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

describe('scenarioEntryInput', () => {
  it('should send nothing for an outcome that proposes nothing', () => {
    expect(scenarioEntryInput([], { entryPath: 'already_inside', framing: 'access_assumed', initialAccessTechniqueExternalId: null })).toEqual({});
  });

  it('should send the framing and the entry path the outcome proposes', () => {
    expect(scenarioEntryInput(['entry_path', 'framing'], { entryPath: 'outside_perimeter', framing: 'access_assumed', initialAccessTechniqueExternalId: null }))
      .toEqual({ framing: 'access_assumed', entryPath: 'outside_perimeter', initialAccessTechniqueExternalId: null });
  });

  it('should drop a technique left behind by an entry path that no longer chooses one', () => {
    expect(scenarioEntryInput(['entry_path'], { entryPath: 'already_inside', framing: 'full_chain', initialAccessTechniqueExternalId: 'T1566' }))
      .toEqual({ entryPath: 'already_inside', initialAccessTechniqueExternalId: null });
  });

  it('should send the technique of a chosen initial access', () => {
    expect(scenarioEntryInput(['entry_path'], { entryPath: 'chosen_initial_access', framing: 'full_chain', initialAccessTechniqueExternalId: 'T1566' }))
      .toEqual({ entryPath: 'chosen_initial_access', initialAccessTechniqueExternalId: 'T1566' });
  });
});

describe('scenarioEntrySchema', () => {
  it('should accept the defaults', () => {
    expect(scenarioEntrySchema.safeParse(DEFAULT_SCENARIO_ENTRY).success).toBe(true);
  });

  it('should refuse a chosen initial access naming no technique, on the technique', () => {
    const result = scenarioEntrySchema.safeParse({ ...DEFAULT_SCENARIO_ENTRY, entryPath: 'chosen_initial_access' });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([['initialAccessTechniqueExternalId']]);
  });
});
