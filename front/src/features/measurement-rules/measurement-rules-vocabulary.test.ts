import { i18n } from '@lingui/core';
import { beforeAll, describe, expect, it } from 'vitest';
import { modeDescription } from './components/measurement-rule-mode';
import { deleteRuleDescription, matchCountHint, RULE_CREATED_MESSAGE, RULE_SAVED_MESSAGE } from './measurement-rules-vocabulary';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

describe('measurement rules vocabulary', () => {
  it('should say a created or saved rule applies to what the sources send next, not to what is on file', () => {
    for (const message of [RULE_CREATED_MESSAGE, RULE_SAVED_MESSAGE]) {
      expect(i18n._(message)).toMatch(/from now on/);
      expect(i18n._(message)).not.toMatch(/\b(remapp|rewrit|recomput|existing)/i);
    }
  });

  it('should say a deleted rule leaves what it mapped until the sources send those findings again', () => {
    expect(deleteRuleDescription()).toMatch(/stays until the sources send/);
  });

  it('should count the findings a rule matches, not the ones it mapped', () => {
    expect(matchCountHint()).toMatch(/match/);
    expect(matchCountHint()).not.toMatch(/\bmap/i);
  });

  it('should say a replace rule sets aside what the sources say from now on, an add rule joining it', () => {
    expect(modeDescription('replace')).toMatch(/from now on no longer counts/);
    expect(modeDescription('add')).toMatch(/join/);
  });
});
