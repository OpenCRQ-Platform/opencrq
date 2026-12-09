/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EffectBadge, FunctionBadge } from './function-badge';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

describe('FunctionBadge', () => {
  it('shows the function alone when it carries no effect', () => {
    render(<FunctionBadge value="prevent" />);

    expect(screen.getByText('Prevent')).toBeDefined();
  });

  it('shows the effects of the link after its function', () => {
    render(<FunctionBadge value="prevent" effects={['blocks_access']} />);
    render(<FunctionBadge value="detect" effects={['collects', 'recognizes']} />);

    expect(screen.getByText('Prevent · blocks access')).toBeDefined();
    expect(screen.getByText('Detect · collects the traces, recognizes the attack')).toBeDefined();
  });
});

describe('EffectBadge', () => {
  it('shows an effect no function reads on its own', () => {
    render(<EffectBadge effect="evicts" />);

    expect(screen.getByText('Evicts the attacker')).toBeDefined();
  });
});
