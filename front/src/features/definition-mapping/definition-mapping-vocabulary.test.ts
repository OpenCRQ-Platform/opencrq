import { i18n } from '@lingui/core';
import { beforeAll, describe, expect, it } from 'vitest';
import { mappingCauseLabel } from './definition-mapping-vocabulary';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

describe('mappingCauseLabel', () => {
  it('should not name a rule for what the upgrade wrote, whatever the database held before it', () => {
    expect(mappingCauseLabel('carried_over')).not.toMatch(/\brules?\b/i);
  });

  it('should name the rule a value of the mapping came from or fell with', () => {
    expect(mappingCauseLabel('rule_applied')).toMatch(/\brule\b/i);
    expect(mappingCauseLabel('rule_no_longer_applies')).toMatch(/\brule\b/i);
  });
});
