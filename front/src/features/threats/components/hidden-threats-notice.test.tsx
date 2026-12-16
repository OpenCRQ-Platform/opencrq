/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { HiddenThreatsAlert, HiddenThreatsHint, ReaderAccessNotice } from './hidden-threats-notice';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const wrapper = ({ children }: { children: ReactNode }) => <I18nProvider i18n={i18n}>{children}</I18nProvider>;

describe('ReaderAccessNotice', () => {
  it('tells an OpenCTI that is not linked to ask an administrator to link it', () => {
    render(<ReaderAccessNotice issue="not_linked" />, { wrapper });

    expect(screen.getByText('Some threats are hidden until OpenCTI is linked.')).toBeTruthy();
    expect(screen.getByText(/Ask an administrator to link OpenCTI to XTM One/)).toBeTruthy();
  });

  it('tells a member OpenCTI does not recognise both causes, and both actions for an OpenCTI administrator', () => {
    render(<ReaderAccessNotice issue="no_account" />, { wrapper });

    expect(screen.getByText('Some threats are hidden because OpenCTI did not recognise you.')).toBeTruthy();
    expect(screen.getByText(/either it has no account for your email, or it does not trust this platform's XTM One.*create an account with the same email, or to make OpenCTI trust XTM One/)).toBeTruthy();
  });

  it('tells a platform XTM One refuses to ask an administrator to check its registration, never to try again', () => {
    render(<ReaderAccessNotice issue="platform_refused" />, { wrapper });

    expect(screen.getByText('Some threats are hidden until XTM One accepts this platform.')).toBeTruthy();
    expect(screen.getByText(/Ask an administrator to check this platform's registration with XTM One/)).toBeTruthy();
    expect(screen.queryByText(/come back|your email/)).toBeNull();
  });

  it('says an outage is temporary and asks nobody to act unless it lasts', () => {
    render(<ReaderAccessNotice issue="unavailable" />, { wrapper });

    expect(screen.getByText('Some threats are hidden for now.')).toBeTruthy();
    expect(screen.getByText(/They come back once the answer does/)).toBeTruthy();
  });

  it('blames the connector\'s own read, never the member\'s', () => {
    render(<ReaderAccessNotice issue="connector_unavailable" />, { wrapper });

    expect(screen.getByText('Some threats are hidden for now.')).toBeTruthy();
    expect(screen.getByText(/could not read OpenCTI with the connector's access/)).toBeTruthy();
    expect(screen.queryByText(/XTM One|your email|account/)).toBeNull();
  });

  it('tells a tenant that lost its OpenCTI connection to ask an administrator to connect it again', () => {
    render(<ReaderAccessNotice issue="no_connection" />, { wrapper });

    expect(screen.getByText('Some threats are hidden because OpenCTI is no longer connected.')).toBeTruthy();
    expect(screen.getByText(/Ask an administrator to connect OpenCTI again/)).toBeTruthy();
  });
});

const access = (threats: 'not_linked' | 'no_account' | 'unavailable' | 'connector_unavailable' | 'no_connection' | null) => ({
  'xtm.readerAccess': { threats, counterparts: { opencti: null, openaev: null } },
});

describe('HiddenThreatsAlert', () => {
  it('shows the notice of the reader\'s issue on a screen that lists threats', async () => {
    renderWithTrpc(<HiddenThreatsAlert />, { answers: access('no_account') });

    expect(await screen.findByText('Some threats are hidden because OpenCTI did not recognise you.')).toBeTruthy();
  });

  it('shows nothing while the reader misses no threat', async () => {
    const { container } = renderWithTrpc(<HiddenThreatsAlert />, { answers: access(null) });

    await waitFor(() => expect(container.textContent).toBe(''));
  });
});

describe('HiddenThreatsHint', () => {
  it('sits beside a figure as a button named by the issue, so a smaller number is not read as a fact', async () => {
    renderWithTrpc(<p>12 <HiddenThreatsHint /></p>, { answers: access('unavailable') });

    expect(await screen.findByRole('button', { name: 'Some threats are hidden for now.' })).toBeTruthy();
  });

  it('shows its explanation when pressed, so a touch reader, who cannot hover, can read it', async () => {
    renderWithTrpc(<p>12 <HiddenThreatsHint /></p>, { answers: access('no_account') });

    await userEvent.click(await screen.findByRole('button', { name: 'Some threats are hidden because OpenCTI did not recognise you.' }));

    expect((await screen.findAllByText(/Ask an OpenCTI administrator to create an account/)).length).toBeGreaterThan(0);
  });

  it('shows nothing while the reader misses no threat', async () => {
    renderWithTrpc(<p>12 <HiddenThreatsHint /></p>, { answers: access(null) });

    await screen.findByText(/12/);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
