/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderWithTrpc } from '../../../../providers/trpc-test-harness';
import { RiskScenarioEditContext } from '../risk-scenario-edit-context';
import { ScenarioCard } from './scenario-card';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const PLAIN_SCENARIO = {
  description: 'Ransomware locks the payment platform.',
  primaryAssets: [{ id: 'a1', name: 'Payment platform' }, { id: 'a2', name: 'Customer data' }],
  attackOutcome: { name: 'Ransomware' },
  owner: { name: 'Alice Martin' },
  framing: 'full_chain' as const,
  entryPath: 'any_initial_access' as const,
  initialAccessTechniqueExternalId: null,
  scenarioProposals: [],
};

const HARVEST_SCENARIO = {
  ...PLAIN_SCENARIO,
  attackOutcome: { name: 'Encrypted Data Exfiltration' },
  framing: 'access_assumed' as const,
  scenarioProposals: ['entry_path', 'framing'] as const,
};

const fieldValues = (label: string): Array<string> => {
  const field = screen.getByText(label).parentElement;
  return [...field?.querySelectorAll('.mt-1 > div > *') ?? []].map((node) => node.textContent ?? '');
};

describe('ScenarioCard', () => {
  it('should give the description, then each parameter under its label', () => {
    renderWithTrpc(<ScenarioCard scenario={PLAIN_SCENARIO} riskScopeName="Acme Bank Digital" />);

    expect(screen.getByText('Ransomware locks the payment platform.')).toBeTruthy();
    expect(fieldValues('Attack Outcome')).toEqual(['Ransomware']);
    expect(fieldValues('Primary Assets')).toEqual(['Payment platform', 'Customer data']);
    expect(fieldValues('Risk scope')).toEqual(['Acme Bank Digital']);
    expect(fieldValues('Owner')).toEqual(['Alice Martin']);
    expect(screen.queryByText('Framing')).toBeNull();
    expect(screen.queryByText('Entry path')).toBeNull();
  });

  it('should show the empty value for a field with none', () => {
    renderWithTrpc(<ScenarioCard scenario={{ ...PLAIN_SCENARIO, description: null, primaryAssets: [], owner: { name: null } }} riskScopeName={undefined} />);

    expect(fieldValues('Primary Assets')).toEqual(['-']);
    expect(fieldValues('Risk scope')).toEqual(['-']);
    expect(fieldValues('Owner')).toEqual(['-']);
    expect(screen.getAllByText('-')).toHaveLength(4);
  });

  it('should show the framing and the entry path an outcome proposes, the framing explained', () => {
    renderWithTrpc(<ScenarioCard scenario={HARVEST_SCENARIO} riskScopeName="Acme Bank Digital" />);

    expect(fieldValues('Framing')[0]).toBe('Access to the traffic assumed');
    expect(screen.getByRole('button', { name: 'What this framing answers' })).toBeTruthy();
    expect(fieldValues('Entry path')).toEqual(['Not used, the capture is given']);
  });

  it('should open the scenario edit drawer from its edit button', () => {
    const openEdit = vi.fn();
    renderWithTrpc(
      <RiskScenarioEditContext value={openEdit}>
        <ScenarioCard scenario={PLAIN_SCENARIO} riskScopeName="Acme Bank Digital" />
      </RiskScenarioEditContext>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit Risk Scenario' }));

    expect(openEdit).toHaveBeenCalledWith('name');
  });

  it('should offer no edit button outside a scenario page', () => {
    renderWithTrpc(<ScenarioCard scenario={PLAIN_SCENARIO} riskScopeName="Acme Bank Digital" />);

    expect(screen.queryByRole('button', { name: 'Edit Risk Scenario' })).toBeNull();
  });
});
