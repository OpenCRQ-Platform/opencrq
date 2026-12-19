/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CapabilityDetail } from '../types/capability';

vi.mock('../hooks/use-function-postures', () => ({
  useFunctionPostures: () => ({ postureOf: () => undefined, notDeployedOnScope: false }),
}));

vi.mock('../hooks/use-tested-assets', () => ({
  useTestedAssets: () => ({ data: undefined }),
}));

vi.mock('./function-test-figures', () => ({
  FunctionTestFigures: ({ capabilityFunction }: { capabilityFunction: string }) => <div data-testid="section">{`${capabilityFunction} figures`}</div>,
}));

vi.mock('./tested-assets-table', () => ({
  TestedAssetsTable: () => <div data-testid="assets">assets</div>,
}));

vi.mock('./capability-techniques-matrix', () => ({
  CapabilityTechniquesMatrix: () => <div data-testid="matrix">matrix</div>,
}));

const { CapabilityFunctionTab } = await import('./capability-function-tab');

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(cleanup);

const CAPABILITY: CapabilityDetail = {
  id: 'c1',
  externalId: 'IDP',
  name: 'Identity and Access Management',
  description: '',
  domain: 'identities',
  position: 19,
  assessment: null,
  lastAssessedAt: null,
  lastAssessedBy: null,
  lastAssessedConnector: null,
  lastDerivedAt: null,
  lastDerivedBy: null,
  assessmentSources: [],
  rungs: [],
  edges: [],
  crosswalk: [],
  protectedFamilies: [],
  rendersUnusable: [],
  parentId: null,
  parent: null,
  layers: [],
  layerLinks: [],
};

describe('CapabilityFunctionTab', () => {
  it('should open on the function\'s figures, then the matrix, with no table by asset where nothing can be measured', () => {
    render(<CapabilityFunctionTab capability={CAPABILITY} capabilityFunction="detect" openTechnique={undefined} onOpenTechnique={() => {}} />);

    const section = screen.getByTestId('section');
    const matrix = screen.getByTestId('matrix');
    expect(section.textContent).toBe('detect figures');
    expect(screen.queryByTestId('assets')).toBeNull();
    expect(section.compareDocumentPosition(matrix) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
