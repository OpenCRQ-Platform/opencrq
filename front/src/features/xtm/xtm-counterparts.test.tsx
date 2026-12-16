/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { XtmCounterpart, XtmEmblemInput } from './xtm-counterparts';
import { FAILED, renderWithTrpc } from '../../providers/trpc-test-harness';
import { emblemProducts, factValueLabel, howItGetsThere, rowCounterparts, safeCounterpartUrl, visibleSurfaceSections, XtmConnectTeaser, xtmEmblemState, XtmOrganizationEmblem, XtmPivotEmblems, XtmPivotPreview, XtmRowMarks, xtmSourceProducts } from './xtm-counterparts';

const canConfigure = vi.fn<() => boolean>();
vi.mock('../../hooks/utils/use-has-manage-security', () => ({ useHasManageSecurity: () => canConfigure() }));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  Link: ({ children, params, className, 'aria-label': label }: { children: ReactNode, params: { connectorSlug: string }, className?: string, 'aria-label'?: string }) => (
    <a href={`/integrations/connectors/${params.connectorSlug}`} aria-label={label} className={className}>{children}</a>
  ),
}));

const CVE = 'CVE-2024-3400';
const CONNECTED = [
  { product: 'opencti', connected: true, url: 'https://opencti.example' },
  { product: 'openaev', connected: false, url: null },
];
const BOTH = [
  { product: 'opencti', connected: true, url: 'https://opencti.example' },
  { product: 'openaev', connected: true, url: 'https://openaev.example' },
];
const MATCH: XtmCounterpart = {
  key: CVE, product: 'opencti', objectId: 'v1', objectType: 'Vulnerability', objectName: 'PAN-OS GlobalProtect', objectUrl: 'https://opencti.example/dashboard/id/v1',
  facts: [{ key: 'findings', value: '3' }],
};
const SOURCED: XtmCounterpart = {
  key: 'ww-onedev-worker-001', product: 'openaev', objectId: 'a1', objectType: 'Asset', objectName: 'ww-onedev-worker-001', objectUrl: 'https://openaev.example/admin/assets/a1', facts: [],
};

beforeAll(() => i18n.load('en', {}));
beforeEach(() => {
  i18n.activate('en');
  canConfigure.mockReturnValue(true);
});
afterEach(() => cleanup());

const renderEmblems = (counterparts: unknown, connections: unknown = CONNECTED, objectKey: string | null = CVE, sourced?: Partial<Record<'opencti' | 'openaev', XtmCounterpart>>) => renderWithTrpc(
  <XtmPivotEmblems kind="VULNERABILITY" objectKey={objectKey} sourced={sourced} />,
  { answers: { 'xtm.connections': connections, 'xtm.counterparts': counterparts === FAILED ? FAILED : { counterparts, unavailable: [] } } },
);

const openSurface = async () => {
  const emblem = await screen.findByTestId('xtm-emblem');
  fireEvent.click(emblem);
  return { emblem, surface: await screen.findByTestId('xtm-surface') };
};

describe('XtmPivotEmblems (single XTM One emblem, parity with opencti #20153)', () => {
  it('draws one icon-only emblem, purple when a product holds the object, with no text', async () => {
    const { container } = renderEmblems([MATCH]);
    const emblem = await screen.findByRole('button', { name: 'Across the XTM Platform' });
    expect(container.textContent).toBe('');
    expect(screen.getAllByTestId('xtm-emblem')).toHaveLength(1);
    expect(emblem.querySelector('[data-testid="xtm-mark"]')?.className).toContain('text-filigran-ia-primary');
    // The outline is the XTM One purple (Sam, 24 Nov 2026).
    expect(emblem.style.borderColor).toBe('var(--color-filigran-ia-primary)');
  });

  it('keeps the XTM One purple outline when nothing is found', async () => {
    renderEmblems([], BOTH);
    const emblem = await screen.findByRole('button', { name: 'Not found across the XTM Platform' });
    expect(emblem.querySelector('[data-testid="xtm-mark"]')?.getAttribute('data-muted')).toBe('true');
    expect(emblem.style.borderColor).toBe('var(--color-filigran-ia-primary)');
  });

  it('opens an anchored surface: the found product with its open button, a Connect entry for a configurer', async () => {
    renderEmblems([MATCH]);
    const { surface } = await openSurface();
    const opencti = within(surface).getByTestId('xtm-section-opencti');
    expect(opencti.getAttribute('data-status')).toBe('found');
    const open = within(opencti).getByRole('link', { name: 'Open in OpenCTI' });
    expect(open.getAttribute('href')).toBe('https://opencti.example/dashboard/id/v1');
    expect(open.getAttribute('target')).toBe('_blank');
    const openaev = within(surface).getByTestId('xtm-section-openaev');
    expect(openaev.getAttribute('data-status')).toBe('not-connected');
    expect(within(openaev).getByRole('link', { name: 'Connect OpenAEV' })).toBeTruthy();
    expect(opencti.compareDocumentPosition(openaev) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('draws the surface as a design system Paper, sections split by a Separator, no hand-rolled rule', async () => {
    renderEmblems([MATCH]);
    const { surface } = await openSurface();
    expect(within(surface).getByTestId('xtm-surface-paper')).toBeTruthy();
    expect(within(surface).getAllByTestId('xtm-surface-separator')).toHaveLength(within(surface).getAllByRole('region').length - 1);
    expect(within(surface).queryByTestId('xtm-surface-separated')).toBeNull();
  });

  it('shows a cut object name whole in a tooltip, and a name that fits without one', async () => {
    const scrollWidth = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(813);
    const clientWidth = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(182);
    try {
      renderEmblems([MATCH]);
      const { surface } = await openSurface();
      const name = within(surface).getByTestId('xtm-object-name');
      await waitFor(() => expect(name.getAttribute('data-cut')).toBe('true'));
      expect(name.closest('[data-state]')).toBeTruthy();
    } finally {
      scrollWidth.mockRestore();
      clientWidth.mockRestore();
    }
    cleanup();
    renderEmblems([MATCH]);
    const { surface } = await openSurface();
    const name = within(surface).getByTestId('xtm-object-name');
    expect(name.getAttribute('data-cut')).toBe('false');
    expect(name.hasAttribute('data-state')).toBe(false);
  });

  it('greys the emblem when no product holds the object, and says how it gets there', async () => {
    renderEmblems([], BOTH);
    const emblem = await screen.findByRole('button', { name: 'Not found across the XTM Platform' });
    expect(emblem.querySelector('[data-testid="xtm-mark"]')?.className).toContain('text-icon-disabled');
    const { surface } = await openSurface();
    expect(within(surface).getByTestId('xtm-section-opencti').getAttribute('data-status')).toBe('not-found');
  });

  it('leaves a product not connected out for a reader who cannot configure', async () => {
    canConfigure.mockReturnValue(false);
    renderEmblems([MATCH]);
    const { surface } = await openSurface();
    expect(within(surface).queryByTestId('xtm-section-openaev')).toBeNull();
    expect(within(surface).queryByRole('link', { name: 'Connect OpenAEV' })).toBeNull();
  });

  it('draws nothing when there is nothing to show', async () => {
    canConfigure.mockReturnValue(false);
    const { container } = renderEmblems([], [{ product: 'opencti', connected: false, url: null }, { product: 'openaev', connected: false, url: null }]);
    await waitFor(() => expect(container.querySelector('[data-testid="xtm-emblem"]')).toBeNull());
  });

  it('says a lookup that failed could not reach the product, never "not found"', async () => {
    renderEmblems(FAILED, BOTH);
    const { emblem, surface } = await openSurface();
    expect(within(surface).getByTestId('xtm-section-opencti').getAttribute('data-status')).toBe('unavailable');
    expect(emblem.getAttribute('aria-label')).toBe('Some of the XTM Platform could not be read');
  });

  it('says why a connected product cannot be read as the reader, by category and per product, never "not found"', async () => {
    renderWithTrpc(<XtmPivotEmblems kind="VULNERABILITY" objectKey={CVE} />, {
      answers: {
        'xtm.connections': BOTH,
        'xtm.counterparts': { counterparts: [], unavailable: [] },
        'xtm.readerAccess': { threats: null, counterparts: { opencti: 'not_linked', openaev: 'no_account' } },
      },
    });
    const { emblem, surface } = await openSurface();

    await waitFor(() => expect(within(surface).getByTestId('xtm-section-opencti').getAttribute('data-status')).toBe('no-access'));
    expect(within(surface).getByTestId('xtm-section-openaev').getAttribute('data-status')).toBe('no-access');
    expect(within(surface).getByText(/OpenCTI is not linked to this platform's XTM One/)).toBeTruthy();
    expect(within(surface).getByText(/OpenAEV has no account for your email.*Ask an administrator of OpenAEV to create one/)).toBeTruthy();
    expect(emblem.getAttribute('aria-label')).toBe('Some of the XTM Platform could not be read');
  });

  it('says a platform XTM One refuses cannot look anything up as the reader, and who has to act', async () => {
    renderWithTrpc(<XtmPivotEmblems kind="VULNERABILITY" objectKey={CVE} />, {
      answers: {
        'xtm.connections': BOTH,
        'xtm.counterparts': { counterparts: [], unavailable: [] },
        'xtm.readerAccess': { threats: null, counterparts: { opencti: 'platform_refused', openaev: 'platform_refused' } },
      },
    });
    const { surface } = await openSurface();

    await waitFor(() => expect(within(surface).getByTestId('xtm-section-opencti').getAttribute('data-status')).toBe('no-access'));
    expect(within(surface).getByText(/cannot look this object up in OpenCTI as you\. Ask an administrator to check this platform's registration with XTM One/)).toBeTruthy();
  });

  it('says a lookup that failed for one product is unavailable there, and keeps what the other found', async () => {
    renderWithTrpc(<XtmPivotEmblems kind="VULNERABILITY" objectKey={CVE} />, {
      answers: { 'xtm.connections': BOTH, 'xtm.counterparts': { counterparts: [MATCH], unavailable: ['openaev'] } },
    });
    const { surface } = await openSurface();

    expect(within(surface).getByTestId('xtm-section-opencti').getAttribute('data-status')).toBe('found');
    expect(within(surface).getByTestId('xtm-section-openaev').getAttribute('data-status')).toBe('unavailable');
  });

  it('says an outage of the product is unavailable, as a failed lookup is', async () => {
    renderWithTrpc(<XtmPivotEmblems kind="VULNERABILITY" objectKey={CVE} />, {
      answers: {
        'xtm.connections': BOTH,
        'xtm.counterparts': { counterparts: [], unavailable: [] },
        'xtm.readerAccess': { threats: null, counterparts: { opencti: 'unavailable', openaev: null } },
      },
    });
    const { surface } = await openSurface();

    await waitFor(() => expect(within(surface).getByTestId('xtm-section-opencti').getAttribute('data-status')).toBe('unavailable'));
    expect(within(surface).getByTestId('xtm-section-openaev').getAttribute('data-status')).toBe('not-found');
  });

  it('puts XTM One first on an asset, and never a connector link for XTM One', async () => {
    const xtmOne: XtmCounterpart = {
      key: 'web-01', product: 'xtmone', objectId: 'x1', objectType: 'asset', objectName: 'web-01', objectUrl: 'https://xtm-one.example/ctem/inventory/assets/x1',
      facts: [{ key: 'criticality', value: 'very_high' }, { key: 'category', value: 'generic_asset' }],
    };
    renderWithTrpc(
      <XtmPivotEmblems kind="ASSET" objectKey="web-01" />,
      { answers: { 'xtm.connections': [{ product: 'xtmone', connected: true, url: 'https://xtm-one.example' }, ...BOTH], 'xtm.counterparts': { counterparts: [xtmOne], unavailable: [] } } },
    );
    const { surface } = await openSurface();
    const sections = within(surface).getAllByRole('region');
    expect(sections[0]?.getAttribute('data-testid')).toBe('xtm-section-xtmone');
    expect(within(sections[0]).getByRole('link', { name: 'Open in XTM One' }).getAttribute('href')).toBe(xtmOne.objectUrl);
  });

  it('draws no XTM One section outside assets', async () => {
    renderEmblems([], [{ product: 'xtmone', connected: true, url: 'https://xtm-one.example' }, ...BOTH]);
    const { surface } = await openSurface();
    expect(within(surface).queryByTestId('xtm-section-xtmone')).toBeNull();
  });

  it('finds a product the object came from by its source link, with no lookup hit needed', async () => {
    renderEmblems([], BOTH, 'ww-onedev-worker-001', { openaev: SOURCED });
    const { surface } = await openSurface();
    expect(within(surface).getByRole('link', { name: 'Open in OpenAEV' }).getAttribute('href')).toBe(SOURCED.objectUrl);
  });
});

describe('XtmOrganizationEmblem', () => {
  const ORGANIZATION: XtmCounterpart = {
    key: 'identity--7e3b1c9a-4d2f-4b8e-a6c1-2f9d0e5b8a31',
    product: 'opencti',
    objectId: 'identity--7e3b1c9a-4d2f-4b8e-a6c1-2f9d0e5b8a31',
    objectType: 'Organization',
    objectName: 'Ledgerline Analytics',
    objectUrl: 'https://opencti.example/dashboard/id/identity--7e3b1c9a-4d2f-4b8e-a6c1-2f9d0e5b8a31',
    facts: [],
  };
  const renderOrganization = (sourced: XtmCounterpart | undefined, connections: unknown = BOTH) => renderWithTrpc(
    <XtmOrganizationEmblem sourced={sourced} />,
    { answers: { 'xtm.connections': connections } },
  );

  it('opens the matched organization in OpenCTI, and lists no other product', async () => {
    renderOrganization(ORGANIZATION);
    await screen.findByRole('button', { name: 'Across the XTM Platform' });
    const { surface } = await openSurface();
    expect(within(surface).getAllByRole('region').map((section) => section.getAttribute('aria-label'))).toEqual(['OpenCTI']);
    expect(within(surface).getByRole('link', { name: 'Open in OpenCTI' }).getAttribute('href')).toBe(ORGANIZATION.objectUrl);
  });

  it('greys the emblem of an unmatched third party and says how it gets there, as an object no product holds', async () => {
    renderOrganization(undefined);
    await screen.findByRole('button', { name: 'Not found across the XTM Platform' });
    const { surface } = await openSurface();
    const opencti = within(surface).getByTestId('xtm-section-opencti');
    expect(opencti.getAttribute('data-status')).toBe('not-found');
    expect(opencti.textContent).toContain('It appears here once it is matched to an organization of OpenCTI.');
  });

  it('says a reader with no OpenCTI account cannot have the organization looked up as them, never "not found"', async () => {
    renderWithTrpc(<XtmOrganizationEmblem sourced={undefined} />, {
      answers: { 'xtm.connections': BOTH, 'xtm.readerAccess': { threats: null, counterparts: { opencti: 'no_account', openaev: null } } },
    });
    const { emblem, surface } = await openSurface();

    await waitFor(() => expect(within(surface).getByTestId('xtm-section-opencti').getAttribute('data-status')).toBe('no-access'));
    expect(within(surface).getByText(/OpenCTI has no account for your email.*Ask an administrator of OpenCTI to create one/)).toBeTruthy();
    expect(emblem.getAttribute('aria-label')).toBe('Some of the XTM Platform could not be read');
  });

  it('draws nothing for a reader who cannot connect OpenCTI while it is not connected', async () => {
    canConfigure.mockReturnValue(false);
    const { container } = renderOrganization(undefined, [{ product: 'opencti', connected: false, url: null }]);
    await waitFor(() => expect(container.querySelector('[data-testid="xtm-emblem"]')).toBeNull());
  });
});

describe('visibleSurfaceSections', () => {
  it('hides checking, and not connected unless the user can connect it (never XTM One)', () => {
    const sections = [
      { product: 'xtmone' as const, state: { kind: 'not-connected' as const } },
      { product: 'opencti' as const, state: { kind: 'checking' as const } },
      { product: 'openaev' as const, state: { kind: 'not-connected' as const } },
    ];
    expect(visibleSurfaceSections(sections, true).map((s) => s.product)).toEqual(['openaev']);
    expect(visibleSurfaceSections(sections, false)).toEqual([]);
  });
});

describe('safeCounterpartUrl', () => {
  it('never follows a non-http link', () => {
    expect(safeCounterpartUrl('javascript:alert(1)')).toBeUndefined();
    expect(safeCounterpartUrl('https://a.example/b')).toBe('https://a.example/b');
  });
});

describe('xtmEmblemState', () => {
  const base: XtmEmblemInput = { connected: true, connectionsFailed: false, counterparts: [], lookupFailed: false, hasKey: true };

  it('reads each state from the connection and the lookup', () => {
    expect(xtmEmblemState('opencti', { ...base, counterparts: [MATCH] })).toEqual({ kind: 'found', counterpart: MATCH });
    expect(xtmEmblemState('opencti', base).kind).toBe('not-found');
    expect(xtmEmblemState('opencti', { ...base, connected: false }).kind).toBe('not-connected');
    expect(xtmEmblemState('opencti', { ...base, connected: undefined }).kind).toBe('checking');
    expect(xtmEmblemState('opencti', { ...base, counterparts: undefined }).kind).toBe('checking');
    expect(xtmEmblemState('opencti', { ...base, lookupFailed: true }).kind).toBe('unavailable');
    expect(xtmEmblemState('opencti', { ...base, hasKey: false, counterparts: undefined }).kind).toBe('not-found');
  });

  it('says a connected product cannot be read as the reader, by category, but only once it is connected', () => {
    expect(xtmEmblemState('opencti', { ...base, readerIssue: 'not_linked' })).toEqual({ kind: 'no-access', issue: 'not_linked' });
    expect(xtmEmblemState('opencti', { ...base, readerIssue: 'no_account' })).toEqual({ kind: 'no-access', issue: 'no_account' });
    expect(xtmEmblemState('opencti', { ...base, readerIssue: 'unavailable' }).kind).toBe('unavailable');
    expect(xtmEmblemState('opencti', { ...base, connected: false, readerIssue: 'not_linked' }).kind).toBe('not-connected');
    expect(xtmEmblemState('opencti', { ...base, hasKey: false, readerIssue: 'not_linked' }).kind).toBe('no-access');
  });

  it('keeps the source link of a sourced object and takes the facts the lookup answered', () => {
    const facts = [{ key: 'findings', value: '2' }];
    const state = xtmEmblemState('openaev', { ...base, sourced: SOURCED, counterparts: [{ ...SOURCED, objectUrl: 'https://elsewhere', facts }] });
    expect(state).toEqual({ kind: 'found', counterpart: { ...SOURCED, facts } });
    expect(xtmEmblemState('openaev', { ...base, connected: undefined, sourced: SOURCED }).kind).toBe('found');
    expect(xtmEmblemState('openaev', { ...base, sourced: SOURCED, readerIssue: 'no_account' }).kind).toBe('found');
  });
});

describe('emblemProducts', () => {
  it('orders XTM One, OpenCTI, OpenAEV on assets and the siblings alone elsewhere', () => {
    expect(emblemProducts('ASSET')).toEqual(['xtmone', 'opencti', 'openaev']);
    expect(emblemProducts('VULNERABILITY')).toEqual(['opencti', 'openaev']);
    expect(emblemProducts('THREAT')).toEqual(['opencti', 'openaev']);
    expect(emblemProducts('ORGANIZATION')).toEqual(['opencti']);
  });
});

describe('howItGetsThere', () => {
  it('names every key the asset lookup sends to XTM One, never a hostname alone', () => {
    expect(howItGetsThere('ASSET', 'xtmone')).toBe('It appears here once a source of the XTM One inventory reports the same OpenAEV asset, name, hostname, URL or address.');
  });

  it('keeps the hostname line for the sibling products', () => {
    expect(howItGetsThere('ASSET', 'opencti')).toBe('It appears here once OpenCTI holds a machine with the same hostname.');
  });
});

describe('factValueLabel', () => {
  it('reads the XTM One inventory enums as labels, other facts as answered', () => {
    expect(factValueLabel('criticality', 'very_high')).toBe('Very High');
    expect(factValueLabel('criticality', 'high')).toBe('High');
    expect(factValueLabel('category', 'generic_asset')).toBe('Generic asset');
    expect(factValueLabel('findings', '3')).toBe('3');
  });
});

describe('xtmSourceProducts', () => {
  it('keeps the XTM products among the sources', () => {
    expect(xtmSourceProducts(['openaev', 'nist', null])).toEqual(['openaev']);
    expect(xtmSourceProducts(['microsoft_graph'])).toEqual([]);
  });
});

describe('XtmConnectTeaser', () => {
  it('shows example fields as labelled skeletons, never figures, and the connect line for a configurer', () => {
    const { container } = renderWithTrpc(<XtmConnectTeaser product="openaev" canConfigure />);
    expect(screen.getByText('OpenAEV is not connected')).toBeTruthy();
    expect(screen.getByText('Simulations')).toBeTruthy();
    expect(screen.getAllByText('Example')).toHaveLength(2);
    expect(screen.getByText('Connect OpenAEV')).toBeTruthy();
    expect(container.textContent).not.toMatch(/\d/);
  });

  it('gives a reader the read-only line instead', () => {
    renderWithTrpc(<XtmConnectTeaser product="opencti" canConfigure={false} />);
    expect(screen.getByText('Ask an administrator to connect OpenCTI.')).toBeTruthy();
    expect(screen.queryByText('Connect OpenCTI')).toBeNull();
  });
});

describe('XtmPivotPreview', () => {
  it('shows what the click opens: product, type, name, facts and the next step', () => {
    renderWithTrpc(<XtmPivotPreview counterpart={MATCH} />);
    expect(screen.getByText('OpenCTI')).toBeTruthy();
    expect(screen.getByText('Vulnerability')).toBeTruthy();
    expect(screen.getByText('PAN-OS GlobalProtect')).toBeTruthy();
    expect(screen.getByText('Findings')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.getByText(/See the reports, relationships and context/)).toBeTruthy();
  });

  it('leaves the fact list out when the product answered none', () => {
    const { container } = renderWithTrpc(<XtmPivotPreview counterpart={{ ...MATCH, facts: [] }} />);
    expect(container.querySelector('dl')).toBeNull();
  });
});

describe('XtmRowMarks', () => {
  it('renders a 16 px mark per counterpart found, nothing without', async () => {
    const { container, rerender } = renderWithTrpc(<XtmRowMarks counterparts={[]} />);
    expect(container.textContent).toBe('');
    rerender(<XtmRowMarks counterparts={[MATCH]} />);
    const link = screen.getByRole('link', { name: 'Open in OpenCTI' });
    expect(link.getAttribute('href')).toBe(MATCH.objectUrl);
    await waitFor(() => expect(link.querySelector<HTMLElement>('[data-testid="xtm-mark"]')?.style.width).toBe('16px'));
    // Found: the design system's highlight ink, the same for every product.
    expect(link.querySelector('[data-testid="xtm-mark"]')?.className).toContain('text-icon-highlight');
  });
});

describe('rowCounterparts on asset rows', () => {
  const asset = (product: 'xtmone' | 'opencti' | 'openaev', key: string, objectId = `${product}-1`): XtmCounterpart => ({
    key, product, objectId, objectType: 'Asset', objectName: key, objectUrl: `https://${product}.example/${objectId}`, facts: [],
  });

  it('orders the marks XTM One, OpenCTI, OpenAEV, whatever order the lookup answered in', () => {
    const answered = [asset('openaev', 'web-01'), asset('opencti', 'web-01'), asset('xtmone', 'web-01')];
    expect(rowCounterparts('ASSET', answered, ['Web-01']).map((c) => c.product)).toEqual(['xtmone', 'opencti', 'openaev']);
  });

  it('shows only the products found for one of the row keys, one mark each', () => {
    const answered = [
      asset('openaev', 'openaev:a1', 'a1'),
      asset('openaev', 'web-01', 'a2'),
      asset('opencti', 'db-01'),
      asset('xtmone', 'web-02'),
    ];
    const marks = rowCounterparts('ASSET', answered, ['openaev:a1', 'web-01', null]);
    expect(marks.map((c) => [c.product, c.objectId])).toEqual([['openaev', 'a1']]);
  });

  it('draws nothing for a row with no key or no match', () => {
    expect(rowCounterparts('ASSET', [asset('xtmone', 'web-01')], [])).toEqual([]);
    expect(rowCounterparts('ASSET', [asset('xtmone', 'web-01')], ['db-01'])).toEqual([]);
    expect(rowCounterparts('ASSET', [], ['web-01'])).toEqual([]);
  });

  it('leaves XTM One out on a kind it holds nothing for', () => {
    const answered = [asset('xtmone', 'CVE-2024-3400'), { ...MATCH }];
    expect(rowCounterparts('VULNERABILITY', answered, ['cve-2024-3400']).map((c) => c.product)).toEqual(['opencti']);
  });

  it('marks a product the row came from by its source link, though the lookup found nothing (a repository)', () => {
    const sourced = { openaev: asset('openaev', 'repo-1', 'repo-1') };
    expect(rowCounterparts('ASSET', [], ['openaev:repo-1'], sourced).map((c) => [c.product, c.objectUrl]))
      .toEqual([['openaev', 'https://openaev.example/repo-1']]);
  });

  it('keeps the source link of a sourced row and takes the facts the lookup answered for that product', () => {
    const facts = [{ key: 'findings', value: '3' }];
    const sourced = { openaev: asset('openaev', 'repo-1', 'repo-1') };
    const answered = [{ ...asset('openaev', 'openaev:repo-1', 'other'), facts }, asset('xtmone', 'openaev:repo-1')];
    const marks = rowCounterparts('ASSET', answered, ['openaev:repo-1'], sourced);
    expect(marks.map((c) => [c.product, c.objectId])).toEqual([['xtmone', 'xtmone-1'], ['openaev', 'repo-1']]);
    expect(marks[1]?.facts).toEqual(facts);
  });

  it('renders the row marks in that order, XTM One first', () => {
    renderWithTrpc(<XtmRowMarks counterparts={rowCounterparts('ASSET', [asset('opencti', 'web-01'), asset('xtmone', 'web-01')], ['web-01'])} />);
    expect(screen.getAllByRole('link').map((l) => l.getAttribute('aria-label'))).toEqual(['Open in XTM One', 'Open in OpenCTI']);
  });
});
