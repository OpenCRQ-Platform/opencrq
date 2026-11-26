/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { LinkDelta, StoredLink } from '../manage-dependencies-utils';
import type { PrimaryCandidateRow } from './primary-asset-candidates';
import type { SupportingCandidateRow } from './supporting-asset-candidates';
import { FAILED, renderWithTrpc } from '../../../providers/trpc-test-harness';
import { ManagePrimaryAssetDependenciesDrawer } from './manage-dependencies-drawer';

const toast = vi.fn();
const release = vi.fn();
const holdDoorbells = vi.fn(() => release);

vi.mock('../../../lib/toast', async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  useToast: () => ({ toast }),
}));

vi.mock('../../../providers/event-stream-provider', () => ({
  useHoldDoorbells: () => holdDoorbells,
}));

const row: SupportingCandidateRow = { id: 'asset-1', name: 'Mail server', derivedName: null, categoryId: 'host', exposure: 'internal', criticality: 'high', derivedCriticality: { level: null, criterion: null, criteria: [] }, sources: [] };
const added: LinkDelta<SupportingCandidateRow> = { [row.id]: { kind: 'add', row, roles: ['stores'] } };

vi.mock('./supporting-asset-candidates', () => ({
  SupportingAssetCandidates: ({ onDeltaChange }: { onDeltaChange: (delta: LinkDelta<SupportingCandidateRow>) => void }) => (
    <button type="button" onClick={() => onDeltaChange(added)}>Link the mail server</button>
  ),
}));

interface CandidatesMockProps {
  tableId: string,
  candidates: ReadonlyArray<PrimaryCandidateRow>,
  storedLinks: ReadonlyMap<string, StoredLink>,
  onDeltaChange: (delta: LinkDelta<PrimaryCandidateRow>) => void,
}

/** Stages, in one click, the removal of every stored link and a Critical link to the first candidate not linked yet. */
vi.mock('./primary-asset-candidates', () => ({
  PrimaryAssetCandidates: ({ tableId, candidates, storedLinks, onDeltaChange }: CandidatesMockProps) => {
    const stage = () => {
      const removals = candidates.flatMap((candidate) => {
        const stored = storedLinks.get(candidate.id);
        return stored === undefined ? [] : [[candidate.id, { kind: 'remove', row: candidate, linkId: stored.linkId }] as const];
      });
      const fresh = candidates.find((candidate) => !storedLinks.has(candidate.id));
      onDeltaChange(Object.fromEntries([
        ...removals,
        ...(fresh === undefined ? [] : [[fresh.id, { kind: 'add', row: fresh, roles: null, strength: 'critical' }] as const]),
      ]));
    };
    return (
      <div>
        <p>{`${tableId}: ${candidates.map((candidate) => candidate.id).join(',')}`}</p>
        <button type="button" onClick={stage}>{`Stage ${tableId}`}</button>
      </div>
    );
  },
}));

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  });
  // jsdom implements no element scrolling, which a tab change asks of the drawer's body.
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: () => undefined });
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const deferred = <T extends object>() => {
  let resolve: (value: T) => void = () => {};
  let reject: (reason: unknown) => void = () => {};
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
};

const listIsInert = () => screen.getByRole('button', { name: 'Link the mail server', hidden: true }).closest('[inert]') !== null;

/** Opens the drawer once its stored links loaded, stages one link and saves; `createLinks` is what the server answers the save with. */
const renderDrawer = async (createLinks: unknown) => {
  const onClose = vi.fn();
  const { calls } = renderWithTrpc(
    <ManagePrimaryAssetDependenciesDrawer open onClose={onClose} primaryAssetId="primary-1" primaryAssetName="Payroll" />,
    {
      answers: {
        'assetDependencies.getSupportToPrimaryLinksByPrimaryAssetId': [],
        'assetDependencies.createSupportToPrimaryLinks': createLinks,
      },
    },
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Link the mail server' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
  return { onClose, calls };
};

describe('ManagePrimaryAssetDependenciesDrawer', () => {
  it('should hold the page refreshes until the save settles, then close behind one toast', async () => {
    const call = deferred<{ skippedIds: Array<string>, goneIds: Array<string> }>();
    const { onClose } = await renderDrawer(call.promise);

    expect(holdDoorbells).toHaveBeenCalledTimes(1);
    expect(release).not.toHaveBeenCalled();

    call.resolve({ skippedIds: [], goneIds: [] });

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(release).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith({ description: '1 dependency change saved.' });
  });

  it('should release the page refreshes when the save fails, and keep the change pending', async () => {
    const { onClose } = await renderDrawer(FAILED);

    await waitFor(() => expect(release).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Save 1 change' })).toBeTruthy();
  });

  it('should drop a link whose asset was deleted meanwhile, and say so instead of a saved toast', async () => {
    const { onClose } = await renderDrawer((links: Array<{ id: string }>) => ({ skippedIds: [], goneIds: links.map((link) => link.id) }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith({ description: '1 link was not created, as its asset was deleted in the meantime.', variant: 'info' });
  });

  it('should keep the list out of reach while the save runs, and give it back when the save fails', async () => {
    const call = deferred<{ skippedIds: Array<string>, goneIds: Array<string> }>();
    await renderDrawer(call.promise);

    expect(listIsInert()).toBe(true);

    call.reject(new Error('unavailable'));

    await waitFor(() => expect(listIsInert()).toBe(false));
  });
});

const scoped = (id: string, organizationId: string): PrimaryCandidateRow => ({
  id,
  name: id,
  organization: { id: organizationId, name: organizationId },
  owner: null,
});

describe('ManagePrimaryAssetDependenciesDrawer, links between primary assets', () => {
  it('should offer the other primary assets of the scope both ways, and save each change in its direction', async () => {
    const onClose = vi.fn();
    const { calls } = renderWithTrpc(
      <ManagePrimaryAssetDependenciesDrawer open onClose={onClose} primaryAssetId="primary-1" primaryAssetName="Payroll" />,
      {
        answers: {
          'assetDependencies.getSupportToPrimaryLinksByPrimaryAssetId': [],
          'primaryAssets.getPrimaryAssetsWithScope': [
            scoped('primary-1', 'scope-1'),
            scoped('primary-2', 'scope-1'),
            scoped('primary-3', 'scope-1'),
            scoped('primary-4', 'scope-2'),
          ],
          'assetDependencies.getPrimaryToPrimaryLinks': [{
            id: 'link-1',
            direction: 'depends',
            relatedAssetId: 'primary-2',
            relatedAssetName: 'primary-2',
            strength: 'important',
            dependencyResourceTypeId: null,
            dependencyResourceTypeName: null,
          }],
          'assetDependencies.createPrimaryToPrimaryLinks': () => ({ skippedIds: [], goneIds: [] }),
          'assetDependencies.deletePrimaryToPrimaryLinks': () => undefined,
        },
      },
    );

    fireEvent.mouseDown(await screen.findByRole('tab', { name: /Depends on/ }), { button: 0 });
    expect(await screen.findByText('manageDependencies-primaryDependsOn: primary-2,primary-3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stage manageDependencies-primaryDependsOn' }));
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Depended on by/ }), { button: 0 });
    fireEvent.click(await screen.findByRole('button', { name: 'Stage manageDependencies-primaryProvidesTo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save 3 changes' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const inputsOf = (path: string) => calls.filter((call) => call.path === path).map((call) => call.input);
    expect(inputsOf('assetDependencies.deletePrimaryToPrimaryLinks')).toEqual([['link-1']]);
    expect(inputsOf('assetDependencies.createPrimaryToPrimaryLinks')).toEqual(expect.arrayContaining([
      [expect.objectContaining({ dependentAssetId: 'primary-1', providerAssetId: 'primary-3', strength: 'critical' })],
      [expect.objectContaining({ dependentAssetId: 'primary-2', providerAssetId: 'primary-1', strength: 'critical' })],
    ]));
    expect(toast).toHaveBeenCalledWith({ description: '3 dependency changes saved.' });
  });
});

describe('ManagePrimaryAssetDependenciesDrawer, one kind of link', () => {
  const answers = {
    'assetDependencies.getSupportToPrimaryLinksByPrimaryAssetId': [],
    'assetDependencies.getPrimaryToPrimaryLinks': [],
    'primaryAssets.getPrimaryAssetsWithScope': [],
  };

  it('should offer only the supporting assets, with no tab', async () => {
    renderWithTrpc(<ManagePrimaryAssetDependenciesDrawer open onClose={vi.fn()} primaryAssetId="primary-1" primaryAssetName="Payroll" linkKinds="supporting" />, { answers });

    expect(await screen.findByRole('dialog', { name: 'Link supporting assets to primary asset Payroll' })).toBeTruthy();
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('should offer only the links between primary assets, both ways', async () => {
    renderWithTrpc(<ManagePrimaryAssetDependenciesDrawer open onClose={vi.fn()} primaryAssetId="primary-1" primaryAssetName="Payroll" linkKinds="primary" />, { answers });

    expect(await screen.findByRole('dialog', { name: 'Link primary assets to primary asset Payroll' })).toBeTruthy();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Depends on · 0', 'Depended on by · 0']);
  });
});
