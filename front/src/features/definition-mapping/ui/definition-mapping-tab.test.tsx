/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { DefinitionMappingTab } from './definition-mapping-tab';

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  useNavigate: () => vi.fn(),
  Link: ({ children }: { children: ReactNode }) => <a href="#">{children}</a>,
}));

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const SMB = 'SMB signing not required';

const UNMAPPED = {
  definitions: [{
    id: '00000000-0000-7000-8000-0000000000d1',
    kind: 'misconfiguration',
    identifier: 'smb signing not required',
    code: null,
    name: SMB,
    testsTechniques: null,
    testsFunction: null,
    testsFamily: null,
    assets: 1,
  }],
  replacedBy: [],
  controls: [],
  techniques: [],
  changes: [],
};

describe('DefinitionMappingTab', () => {
  it('should say nothing false on an unmapped finding a rule already targets, which its source has not sent again', async () => {
    renderWithTrpc(
      <DefinitionMappingTab address={{ type: 'misconfiguration', check: 'reported-weakness', kind: 'reported_weakness', detail: SMB }} groupsExpectations={false} />,
      { answers: { 'measurementRules.getFindingMapping': UNMAPPED, 'capabilities.hasManageSecurity': true } },
    );

    const body = await screen.findByText(/^Nothing maps this finding for now/);

    expect(body.textContent).not.toMatch(/no rule/i);
    expect(body.textContent).toMatch(/A rule applies to what its sources send after it\./);
    expect(screen.getByText('Not mapped')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create a mapping rule' })).toBeTruthy();
  });
});
