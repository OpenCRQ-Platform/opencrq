/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, render, screen } from '@testing-library/react';
import type * as TanstackRouter from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { HighlightedTechnique } from '../../../../components/shared/ttp-matrix-cell';
import type { RendersUnusableLink } from '../types/capability';
import { RendersUnusableTechniques } from './renders-unusable-techniques';

const navigate = vi.fn();

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...await importOriginal<typeof TanstackRouter>(),
  useNavigate: () => (...args: Array<unknown>) => navigate(...args),
}));

type Row = RendersUnusableLink & { id: string };

interface PageProps {
  data: Array<Row>,
  columns: Array<{ id: string, cell?: (context: { row: { original: Row } }) => ReactNode }>,
  highlightedTechniques: Array<HighlightedTechnique>,
  defaultColor?: string,
  onClickRow?: (row: { original: Row }) => void,
}

const pageProps: { current: PageProps | null } = { current: null };

vi.mock('../../../../components/ui/data-page-layout', () => ({
  DataPageWithTtpMatrix: (props: PageProps) => {
    pageProps.current = props;
    return (
      <div>
        {props.data.map((row) => (
          <div key={row.id}>{props.columns.map((column) => <span key={column.id}>{column.cell?.({ row: { original: row } })}</span>)}</div>
        ))}
      </div>
    );
  },
}));

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
  pageProps.current = null;
  navigate.mockReset();
});

const LINKS: Array<RendersUnusableLink> = [
  { techniqueId: 't1040', techniqueExternalId: 'T1040', techniqueName: 'Network Sniffing', unusableDuration: 'classical' },
  { techniqueId: 't1557', techniqueExternalId: 'T1557', techniqueName: 'Adversary-in-the-Middle', unusableDuration: 'beyond_quantum_horizon' },
];

describe('RendersUnusableTechniques', () => {
  it('should list each technique with how long its data stays unreadable', () => {
    render(<RendersUnusableTechniques links={LINKS} />);

    expect(screen.getByRole('heading', { name: 'Techniques' })).toBeTruthy();
    expect(pageProps.current?.columns.map((column) => column.id)).toEqual(['techniqueExternalId', 'unusableDuration']);
    expect(screen.getByText('Until a quantum computer can decrypt')).toBeTruthy();
    expect(screen.getByText('Beyond the day a quantum computer can decrypt')).toBeTruthy();
  });

  it('should colour each technique on the matrix and name its duration in the tooltip', () => {
    render(<RendersUnusableTechniques links={LINKS} />);

    expect(pageProps.current?.defaultColor).toBe('green');
    expect(pageProps.current?.highlightedTechniques).toEqual([
      expect.objectContaining({ id: 't1040', color: 'green', categoryLabel: 'Renders unusable', tooltipExtra: [{ label: 'Unreadable', value: 'Until a quantum computer can decrypt' }] }),
      expect.objectContaining({ id: 't1557', tooltipExtra: [{ label: 'Unreadable', value: 'Beyond the day a quantum computer can decrypt' }] }),
    ]);
  });

  it('should open the technique a row names', () => {
    render(<RendersUnusableTechniques links={LINKS} />);

    pageProps.current?.onClickRow?.({ original: { ...LINKS[0], id: LINKS[0].techniqueId } });

    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({
      to: '/$tenantId/{-$organizationId}/settings/taxonomies/mitre-attack/techniques/$techniqueExternalId',
    }));
  });
});
