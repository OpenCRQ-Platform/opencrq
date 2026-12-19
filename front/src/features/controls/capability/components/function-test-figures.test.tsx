/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { CapabilityEdge } from '../types/capability';
import type { ProvenPosture } from '../utils/validation-summary-utils';
import { FunctionTestFigures } from './function-test-figures';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(cleanup);

const renderFigures = (figures: ReactElement) => render(<I18nProvider i18n={i18n}>{figures}</I18nProvider>);

const edge = (techniqueId: string, fn: CapabilityEdge['function'] = 'prevent'): CapabilityEdge => ({
  techniqueId,
  techniqueExternalId: techniqueId.toUpperCase(),
  techniqueName: techniqueId,
  function: fn,
  source: 'catalogue',
  state: 'recommended',
  tactics: [],
});

const EDGES = Array.from({ length: 14 }, (_, index) => edge(`t${index}`));

/** The worked example of the observation tests: 7 tests held of 11, on 2 of 14 techniques. */
const POSTURE: ProvenPosture = {
  tested: 2,
  tests: 11,
  heldTests: 7,
  missed: 4,
  successRate: 7 / 11,
  missedShare: 4 / 11,
  tone: 'destructive',
  credited: 14,
  coverageRate: 2 / 14,
  latestProofAt: new Date('2026-12-16T10:00:00Z'),
};

const tileOf = (label: string): string => screen.getByText(label).parentElement?.textContent ?? '';

describe('FunctionTestFigures', () => {
  it('should count the tests together across the assets, the perimeter tested and the assets reached', () => {
    renderFigures(<FunctionTestFigures capabilityFunction="prevent" edges={EDGES} posture={POSTURE} notDeployedOnScope={false} assetsTested={3} />);

    expect(tileOf('Tests prevented')).toContain('7 of 11');
    expect(tileOf('Tests prevented')).toContain('Success rate 64%, every open test on every asset counted once');
    expect(tileOf('Proof coverage')).toContain('2 of 14 techniques');
    expect(tileOf('Assets tested')).toContain('3');
    expect(tileOf('Assets tested')).toContain('4 tests not prevented, last test Dec 16, 2026');
  });

  it('should say no test where the function is measured and nothing tested it', () => {
    const untested = { ...POSTURE, tested: 0, tests: 0, heldTests: 0, missed: 0, successRate: 0, coverageRate: 0, latestProofAt: null };
    renderFigures(<FunctionTestFigures capabilityFunction="detect" edges={EDGES.map((item) => edge(item.techniqueId, 'detect'))} posture={untested} notDeployedOnScope={false} assetsTested={0} />);

    expect(tileOf('Tests detected')).toContain('No test');
    expect(tileOf('Proof coverage')).toContain('0 of 14 techniques');
  });

  it('should state the credited perimeter alone where nothing can be measured', () => {
    renderFigures(<FunctionTestFigures capabilityFunction="prevent" edges={EDGES} notDeployedOnScope={false} assetsTested={undefined} />);

    expect(tileOf('Techniques covered')).toContain('14');
    expect(screen.queryByText('Tests prevented')).toBeNull();
  });
});
