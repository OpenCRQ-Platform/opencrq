import { i18n } from '@lingui/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { messages as frenchMessages } from '../../locales/fr/messages.po';
import { dismissedStateLabel } from '../finding-detail/dismissal-vocabulary';
import { syncRuleSummary } from './sync-rule-vocabulary';

const ALL = { enabled: true, scanners: null };
const NONE = { enabled: false, scanners: null };

beforeEach(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

describe('syncRuleSummary', () => {
  it('should say what the rule synchronizes', () => {
    expect(syncRuleSummary(ALL)).toBe('All synchronized');
    expect(syncRuleSummary(NONE)).toBe('Not synchronized');
    expect(syncRuleSummary({ enabled: true, scanners: ['openaev_nmap', 'openaev_nuclei'] })).toBe('Only from Nmap, Nuclei');
  });

  it('should agree with no type in French, where a finding left out keeps its own word', () => {
    i18n.load('fr', frenchMessages);
    i18n.activate('fr');

    expect(syncRuleSummary(ALL)).toBe('Synchronisation complète');
    expect(syncRuleSummary(NONE)).toBe('Aucune synchronisation');
    expect(dismissedStateLabel({ kind: 'cve', origin: 'left_out', dismissalType: null })).toBe('Non synchronisé');
  });
});
