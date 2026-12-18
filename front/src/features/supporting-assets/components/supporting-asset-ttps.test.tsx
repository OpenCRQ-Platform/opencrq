/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import type { SortingState } from '@tanstack/react-table';
import type { LegacyColumnDef as ColumnDef } from '@tanstack/react-table/legacy';
import { getCoreRowModel, getSortedRowModel, useLegacyTable } from '@tanstack/react-table/legacy';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { z } from 'zod';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { HighlightedTechnique } from '../../../components/shared/ttp-matrix-cell';
import { TooltipHintProvider } from '../../../components/shared/tooltip-hint';
import { FAILED, NEVER, renderWithTrpc } from '../../../providers/trpc-test-harness';
import { SupportingAssetTtps } from './supporting-asset-ttps';

interface PageProps {
  data: Array<{ id: string, verdict?: string, inCategory?: boolean, pertinence?: string | null, tactics?: Array<string> }>,
  columns: Array<ColumnDef<{ id: string }>>,
  isLoading?: boolean,
  leftHeaderContent?: ReactNode,
  matrixHeader?: ReactNode,
  highlightedTechniques: Array<HighlightedTechnique>,
  forceHighlightedOnly?: boolean,
  expandHighlightedSubTechniques?: boolean,
}

const pageProps: { current: PageProps | null } = { current: null };

vi.mock('../../../components/ui/data-page-layout', () => ({
  DataPageWithTtpMatrix: (props: PageProps) => {
    pageProps.current = props;
    return <div data-testid="page">{props.leftHeaderContent}{props.matrixHeader}</div>;
  },
}));

vi.mock('../../../hooks', async (importOriginal) => {
  const { useState } = await import('react');
  return {
    ...await importOriginal<Record<string, unknown>>(),
    useUrlListFilters: (schema: z.ZodType<Record<string, unknown>>) => {
      const [search, setSearch] = useState<Record<string, unknown>>({});
      return { filters: schema.parse(search), setFilters: (patch: Record<string, unknown>) => setSearch((prev) => ({ ...prev, ...patch })) };
    },
  };
});

vi.mock('./technique-reading-drawer', () => ({
  TechniqueReadingDrawer: () => null,
}));

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
  pageProps.current = null;
});

const TECHNIQUES = [
  { id: 't1190', externalId: 'T1190', name: 'Exploit Public-Facing Application' },
  { id: 't1133', externalId: 'T1133', name: 'External Remote Services' },
  { id: 't1078', externalId: 'T1078', name: 'Valid Accounts' },
];

const MATRIX = {
  tactics: [{ id: 'ta0001', externalId: 'TA0001', name: 'Initial Access', order: 1 }],
  techniques: [
    ...TECHNIQUES.map((technique) => ({ ...technique, parentTechniqueId: null })),
    { id: 't1595', externalId: 'T1595', name: 'Active Scanning', parentTechniqueId: null },
  ],
  junctions: [{ tacticId: 'ta0001', techniqueId: 't1190' }],
};

const scored = (id: string, externalId: string, score: number) => ({
  mitreTechniqueId: id,
  externalId,
  name: externalId,
  score,
  evidenceId: 'finding',
  source: 'finding',
  lane: 'curated',
});

const susceptible = (id: string, score: number) => ({
  mitreTechniqueId: id,
  externalId: 'T1566',
  name: 'Phishing',
  score,
  evidenceId: null,
  source: 'susceptibility',
  lane: null,
  susceptibility: { declared: false, expired: false, measuredOn: null, rate: 0.07 },
});

const NO_SCORES = { techniques: [], findings: [] };
const NO_TESTS = { prevention: null, detection: null, techniques: [] };

const opened = (mitreTechniqueId: string, techniqueExternalId: string, fn: string, evidenceId = 'legacy') => ({
  mitreTechniqueId,
  techniqueExternalId,
  name: techniqueExternalId,
  function: fn,
  evidenceId,
  check: 'tls-pqc',
  kind: 'legacy_protocol',
  findingName: 'Legacy TLS protocol accepted',
  findingKind: 'misconfiguration',
  port: 443,
  sources: ['openaev'],
});

/** Renders the tab once every read that is not left pending has settled, and returns the props the page got. */
const renderTab = async (scores: unknown, tests: unknown = NO_TESTS, misconfigurations: unknown = [], applicable: unknown = []) => {
  const { queryClient } = renderWithTrpc(
    <SupportingAssetTtps categoryId="web_application" supportingAssetId="00000000-0000-0000-0000-0000000000a1" assetName="Portal" />,
    {
      answers: {
        'supportingAssets.getTechniquesByCategory': TECHNIQUES,
        'supportingAssets.getApplicableTechniquesForAsset': applicable,
        'findingScore.getAssetTechniqueScores': scores,
        'findingScore.getAssetTechniqueTests': tests,
        'measurementRules.getAssetMisconfigurationTechniques': misconfigurations,
        'mitreAttack.getMatrix': MATRIX,
      },
    },
  );
  const pendingReads = [scores, tests].filter((answer) => answer === NEVER).length;
  await waitFor(() => expect(queryClient.isFetching()).toBe(pendingReads));
  await act(async () => {});
  return pageProps.current;
};

const columnIds = (props: PageProps | null) => (props?.columns ?? []).map((column) => column.id);
const verdicts = (props: PageProps | null) => Object.fromEntries((props?.data ?? []).map((row) => [row.id, row.verdict]));

const renderCell = (props: PageProps, columnId: string, rowId: string) => {
  const column = props.columns.find((candidate) => candidate.id === columnId)!;
  const row = { original: props.data.find((candidate) => candidate.id === rowId) };
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the cell reads only its row
  render(<I18nProvider i18n={i18n}><TooltipHintProvider>{(column.cell as (context: unknown) => ReactNode)({ row })}</TooltipHintProvider></I18nProvider>);
};

const TESTS = {
  prevention: { held: 23, total: 100 },
  detection: null,
  techniques: [
    { mitreTechniqueId: 't1190', prevention: { held: 0, total: 4 }, detection: { held: 1, total: 4 } },
    { mitreTechniqueId: 't1133', prevention: { held: 23, total: 100 }, detection: null },
    { mitreTechniqueId: 't1595', prevention: { held: 0, total: 6 }, detection: { held: 0, total: 6 } },
  ],
};

describe('SupportingAssetTtps', () => {
  it('should show the page loading, not the empty state, while its reads are pending', () => {
    renderWithTrpc(<SupportingAssetTtps categoryId="web_application" supportingAssetId="00000000-0000-0000-0000-0000000000a1" assetName="Portal" />, {
      answers: {
        'supportingAssets.getTechniquesByCategory': NEVER,
        'supportingAssets.getApplicableTechniquesForAsset': NEVER,
        'findingScore.getAssetTechniqueScores': NEVER,
        'findingScore.getAssetTechniqueTests': NEVER,
        'measurementRules.getAssetMisconfigurationTechniques': NEVER,
        'mitreAttack.getMatrix': NEVER,
      },
    });

    expect(pageProps.current?.isLoading).toBe(true);
    expect(screen.queryByText('No ATT&CK techniques associated')).toBeNull();
  });

  it('should count the cells the reader\'s clearance hides, not show the empty state, on an asset whose every cell is hidden', async () => {
    const { queryClient } = renderWithTrpc(
      <SupportingAssetTtps categoryId="web_application" supportingAssetId="00000000-0000-0000-0000-0000000000a1" assetName="Portal" />,
      {
        answers: {
          'supportingAssets.getTechniquesByCategory': [],
          'supportingAssets.getApplicableTechniquesForAsset': [],
          'findingScore.getAssetTechniqueScores': { ...NO_SCORES, hidden: [{ verdict: 'open_untested', shownAs: null }] },
          'findingScore.getAssetTechniqueTests': NO_TESTS,
          'mitreAttack.getMatrix': MATRIX,
        },
      },
    );
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    await act(async () => {});

    expect(screen.queryByText('No ATT&CK techniques associated')).toBeNull();
    expect(pageProps.current?.data).toEqual([]);
    expect(screen.getByText(/1 hidden by your clearance/)).toBeTruthy();
  });

  it('should keep the page loading until the scores are read', async () => {
    expect((await renderTab(NEVER))?.isLoading).toBe(true);
  });

  it('should keep the page loading until the OpenAEV results are read', async () => {
    expect((await renderTab(NO_SCORES, NEVER))?.isLoading).toBe(true);
  });

  it.each([
    ['the scores', FAILED, NO_TESTS],
    ['the OpenAEV results', NO_SCORES, FAILED],
  ])('should give no verdict when %s cannot be read, rather than read the failure as no data', async (_, scores, tests) => {
    await renderTab(scores, tests);

    expect(screen.getByText('The technique readings could not be loaded.')).toBeTruthy();
    expect(screen.queryByTestId('page')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Exposed/ })).toBeNull();
  });

  it('should draw the verdict, ID, technique, pertinence, vulnerability, misconfiguration, complianceCheck, prevention and detection columns, in that order', async () => {
    expect(columnIds(await renderTab(NO_SCORES))).toEqual(['verdict', 'externalId', 'name', 'pertinence', 'vulnerability', 'misconfiguration', 'complianceCheck', 'prevention', 'detection']);
  });

  describe('a failed compliance check', () => {
    const failedCheck = (mitreTechniqueId: string, techniqueExternalId: string) => ({
      ...opened(mitreTechniqueId, techniqueExternalId, 'prevent', 'tls13'),
      kind: 'no_tls13',
      findingKind: 'compliance_check',
    });

    it('should read the compliance check on its own cell and column, and leave the misconfiguration reading alone', async () => {
      const props = await renderTab(NO_SCORES, NO_TESTS, [failedCheck('t1078', 'T1078')]);
      const readings = props?.highlightedTechniques.find((technique) => technique.id === 't1078')?.readings;

      expect(verdicts(props)).toMatchObject({ t1078: 'open_untested' });
      expect(readings?.[1]).toMatchObject({ label: 'Misconfiguration: none opens it here', figure: '' });
      expect(readings?.[2]).toMatchObject({ label: 'Compliance check: 1 fails here', figure: '1', color: 'var(--color-feedback-error-tertiary)' });
      renderCell(props!, 'complianceCheck', 't1078');
      renderCell(props!, 'misconfiguration', 't1078');
      expect(screen.getByText('TLS 1.3 supported')).toBeTruthy();
      expect(screen.getByText('No misconfiguration')).toBeTruthy();
    });
  });

  describe('a misconfiguration', () => {
    it('should weigh in the verdict as a vulnerability does, and make a technique outside the category relevant here', async () => {
      const props = await renderTab(NO_SCORES, TESTS, [opened('t1190', 'T1190', 'prevent'), opened('t1595', 'T1595', 'prevent')]);

      expect(verdicts(props)).toMatchObject({ t1190: 'exposed', t1595: 'exposed' });
      expect(props?.data.find((row) => row.id === 't1595')).toMatchObject({ inCategory: true, pertinence: 'misconfiguration' });
    });

    it('should name a failed compliance check as the door of a technique only it opens, and a misconfiguration where both do', async () => {
      const failedCheck = (mitreTechniqueId: string, externalId: string, evidenceId: string) => ({ ...opened(mitreTechniqueId, externalId, 'prevent', evidenceId), kind: 'no_tls13', findingKind: 'compliance_check' });
      const props = await renderTab(NO_SCORES, TESTS, [failedCheck('t1595', 'T1595', 'check')]);

      expect(verdicts(props)).toMatchObject({ t1595: 'exposed' });
      expect(props?.data.find((row) => row.id === 't1595')).toMatchObject({ inCategory: true, pertinence: 'failed_test' });
      cleanup();

      const both = await renderTab(NO_SCORES, TESTS, [failedCheck('t1595', 'T1595', 'check'), opened('t1595', 'T1595', 'prevent')]);
      expect(both?.data.find((row) => row.id === 't1595')).toMatchObject({ inCategory: true, pertinence: 'misconfiguration' });
    });

    it('should stop counting a misconfiguration whose function the filter leaves out, its reading greyed on the cell', async () => {
      const props = await renderTab(NO_SCORES, NO_TESTS, [opened('t1078', 'T1078', 'renders_unusable')]);
      expect(verdicts(props)).toMatchObject({ t1078: 'open_untested' });
      expect(props?.highlightedTechniques.find((technique) => technique.id === 't1078')?.readings?.[1]).toMatchObject({
        figure: '1',
        label: 'Misconfiguration: 1 opens it here',
        color: 'var(--color-feedback-error-tertiary)',
      });

      fireEvent.keyDown(screen.getByRole('button', { name: /^Function/ }), { key: 'Enter' });
      fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Keeps stolen data unreadable' }));

      expect(verdicts(pageProps.current)).toMatchObject({ t1078: 'not_assessed' });
      expect(pageProps.current?.highlightedTechniques.find((technique) => technique.id === 't1078')?.readings?.[1]).toMatchObject({
        figure: '1',
        label: 'Misconfiguration: not counted by the filter',
        color: 'var(--text-default-disabled)',
      });
    });

    it('should name the defect in the list, or how many open the technique', async () => {
      const props = await renderTab(NO_SCORES, NO_TESTS, [opened('t1078', 'T1078', 'prevent'), opened('t1190', 'T1190', 'prevent'), opened('t1190', 'T1190', 'prevent', 'second')]);
      renderCell(props!, 'misconfiguration', 't1078');
      renderCell(props!, 'misconfiguration', 't1190');
      renderCell(props!, 'misconfiguration', 't1133');

      expect(screen.getByText('Legacy TLS protocol accepted')).toBeTruthy();
      expect(screen.getByText('2 misconfigurations')).toBeTruthy();
      expect(screen.getByText('No misconfiguration')).toBeTruthy();
    });
  });

  describe('the function filter', () => {
    it('should stop counting the detection tests once Detect is left out', async () => {
      const props = await renderTab(NO_SCORES, { ...TESTS, techniques: [{ mitreTechniqueId: 't1133', prevention: { held: 0, total: 1 }, detection: { held: 1, total: 1 } }] });
      expect(verdicts(props)).toMatchObject({ t1133: 'held' });

      fireEvent.keyDown(screen.getByRole('button', { name: /^Function/ }), { key: 'Enter' });
      fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Detect' }));

      expect(verdicts(pageProps.current)).toMatchObject({ t1133: 'not_held' });
      expect(pageProps.current?.highlightedTechniques.find((technique) => technique.id === 't1133')?.readings?.[4]).toMatchObject({
        figure: '1/1',
        label: 'Detection: not counted by the filter',
      });
    });
  });

  it('should give every technique its verdict, a tested one outside the category included', async () => {
    const props = await renderTab({ techniques: [scored('t1190', 'T1190', 82), scored('t1078', 'T1078', 40)], findings: [] }, TESTS);

    expect(verdicts(props)).toEqual({ t1190: 'exposed', t1133: 'not_held', t1078: 'open_untested', t1595: 'out_of_category' });
    expect(props?.data.find((row) => row.id === 't1190')?.tactics).toEqual(['Initial Access']);
  });

  it('should list a technique outside the category that an open finding names', async () => {
    const props = await renderTab(NO_SCORES, NO_TESTS, [], [{ id: 't1595', externalId: 'T1595', name: 'Active Scanning' }]);

    expect(verdicts(props)).toEqual({ t1190: 'not_assessed', t1133: 'not_assessed', t1078: 'not_assessed', t1595: 'out_of_category' });
  });

  it('should list a technique outside the category that a score reads, as carried', async () => {
    const props = await renderTab({ techniques: [scored('t1595', 'T1595', 50)], findings: [] });

    expect(verdicts(props)).toEqual({ t1190: 'not_assessed', t1133: 'not_assessed', t1078: 'not_assessed', t1595: 'open_untested' });
  });

  it('should sort the list by verdict, exposed first, and an unscored technique after every score', async () => {
    const props = await renderTab({ techniques: [scored('t1190', 'T1190', 82), scored('t1078', 'T1078', 40)], findings: [] }, TESTS);
    const sortedBy = (sorting: SortingState): Array<string> => {
      const { result } = renderHook(() => useLegacyTable({
        data: props!.data,
        columns: props!.columns,
        state: { sorting },
        getCoreRowModel: getCoreRowModel(),
        getSortedRowModel: getSortedRowModel(),
      }));
      return result.current.getSortedRowModel().rows.map((row) => row.original.id);
    };

    expect(sortedBy([{ id: 'verdict', desc: false }])).toEqual(['t1190', 't1078', 't1133', 't1595']);
    expect(sortedBy([{ id: 'vulnerability', desc: true }]).slice(0, 2)).toEqual(['t1190', 't1078']);
    expect(sortedBy([{ id: 'vulnerability', desc: false }]).slice(0, 2)).toEqual(['t1078', 't1190']);
  });

  it('should name the susceptibility, not a missing finding, on the phishing cell of a person', async () => {
    const props = await renderTab({ techniques: [susceptible('t1078', 7)], findings: [] });
    renderCell(props!, 'vulnerability', 't1078');

    expect(screen.getByText('Susceptibility')).toBeTruthy();
    expect(screen.queryByText('No finding')).toBeNull();
  });

  it('should say a reading was never tested here rather than draw a zero', async () => {
    const props = await renderTab(NO_SCORES, TESTS);
    renderCell(props!, 'detection', 't1133');

    expect(screen.getByText('Never tested here')).toBeTruthy();
  });

  describe('the tiles', () => {
    const tile = (name: RegExp) => screen.getByRole('button', { name });

    it('should count every verdict but out of category, which has no tile', async () => {
      await renderTab({ techniques: [scored('t1190', 'T1190', 82), scored('t1078', 'T1078', 40)], findings: [] }, TESTS);

      expect(tile(/^Exposed/).textContent).toContain('1');
      expect(tile(/^Not held/).textContent).toContain('1');
      expect(tile(/^Open, untested/).textContent).toContain('1');
      expect(tile(/^Held/).textContent).toContain('0');
      expect(tile(/^Not assessed/).textContent).toContain('0');
      expect(screen.queryByRole('button', { name: /^Out of category/ })).toBeNull();
    });

    it('should filter the matrix and the list to a verdict, and clear it on a second click', async () => {
      await renderTab({ techniques: [scored('t1190', 'T1190', 82)], findings: [] }, TESTS);

      fireEvent.click(tile(/^Exposed/));
      expect(pageProps.current?.data.map((row) => row.id)).toEqual(['t1190']);
      expect(pageProps.current?.highlightedTechniques.map((technique) => technique.id)).toEqual(['t1190']);
      expect(pageProps.current?.forceHighlightedOnly).toBe(true);
      expect(pageProps.current?.expandHighlightedSubTechniques).toBe(true);
      expect(tile(/^Exposed/).getAttribute('aria-pressed')).toBe('true');

      fireEvent.click(tile(/^Exposed/));
      expect(pageProps.current?.data).toHaveLength(4);
      expect(pageProps.current?.forceHighlightedOnly).toBe(false);
      expect(pageProps.current?.expandHighlightedSubTechniques).toBe(false);
    });
  });

  describe('the legend', () => {
    it('should name the category beside the not assessed swatch', async () => {
      await renderTab(NO_SCORES, NO_TESTS);

      expect(screen.getByText('Not assessed (Web application category)')).toBeTruthy();
    });
  });

  describe('a matrix cell', () => {
    const highlightOf = (props: PageProps | null, id: string) => props?.highlightedTechniques.find((technique) => technique.id === id);
    const readingLabels = (highlight: HighlightedTechnique | undefined) => highlight?.readings?.map((reading) => reading.label);

    it('should read a vulnerability score beside two faint icons when OpenAEV never tested it', async () => {
      const highlight = highlightOf(await renderTab({ techniques: [scored('t1078', 'T1078', 98)], findings: [] }, TESTS), 't1078');

      expect(readingLabels(highlight)).toEqual([
        'Vulnerability: 98 out of 100, Critical band',
        'Misconfiguration: none opens it here',
        'Compliance check: none fails here',
        'Prevention: never tested here',
        'Detection: never tested here',
      ]);
      expect(highlight?.readings?.slice(1).map((reading) => [reading.color, reading.figure])).toEqual([
        ['var(--text-default-disabled)', ''],
        ['var(--text-default-disabled)', ''],
        ['var(--text-default-disabled)', ''],
        ['var(--text-default-disabled)', ''],
      ]);
      expect(highlight?.bars).toBeUndefined();
    });

    it('should read the susceptibility of a person as such, never as a vulnerability', async () => {
      const highlight = highlightOf(await renderTab({ techniques: [susceptible('t1078', 7)], findings: [] }, TESTS), 't1078');

      expect(readingLabels(highlight)?.[0]).toBe('Susceptibility: 7 out of 100, Low band');
    });

    it('should read the ratio, never the share, on a cell OpenAEV tested that no finding opens', async () => {
      const highlight = highlightOf(await renderTab(NO_SCORES, TESTS), 't1133');

      expect(readingLabels(highlight)).toEqual([
        'Vulnerability: no finding',
        'Misconfiguration: none opens it here',
        'Compliance check: none fails here',
        'Prevention: prevented 23/100 on this asset',
        'Detection: never tested here',
      ]);
      expect(highlight?.readings?.[3]?.figure).toBe('23/100');
    });

    it('should keep the verdict hue on a tested cell', async () => {
      const props = await renderTab({ techniques: [scored('t1190', 'T1190', 82)], findings: [] }, TESTS);

      expect(highlightOf(props, 't1190')).toMatchObject({ accent: 'var(--color-feedback-error-primary)', categoryLabel: 'Exposed' });
      expect(highlightOf(props, 't1133')).toMatchObject({ accent: 'var(--color-feedback-warning-primary)', categoryLabel: 'Not held' });
    });

    it('should outline an out-of-category cell with no hue', async () => {
      const highlight = highlightOf(await renderTab(NO_SCORES, TESTS), 't1595');

      expect(highlight).toMatchObject({ outlined: true, marker: 'Out of category', categoryLabel: 'Out of category' });
      expect(highlight?.accent).toBeUndefined();
    });

    it('should tint a technique the category carries with no reading in blue, as not assessed', async () => {
      const highlight = highlightOf(await renderTab(NO_SCORES, NO_TESTS), 't1078');

      expect(highlight?.categoryLabel).toBe('Not assessed');
      expect(highlight?.accent).toBe('var(--color-feedback-info-primary)');
      expect(highlight?.readings?.map((reading) => reading.figure)).toEqual(['', '', '', '', '']);
      expect(highlight?.renderLink).toBeDefined();
    });
  });
});
