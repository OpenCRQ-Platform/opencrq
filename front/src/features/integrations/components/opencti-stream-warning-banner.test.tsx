/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { OpenctiStreamWarningBanner } from './opencti-stream-warning-banner';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const MISSING_STREAM = 'This Live Stream no longer exists in OpenCTI';

const answers = (hasManageSecurity: boolean) => ({
  'capabilities.hasManageSecurity': hasManageSecurity,
  'opencti.getSettings': { streamId: 'gone' },
  'opencti.listStreams': [],
});

describe('OpenctiStreamWarningBanner', () => {
  it('should warn a security manager that the configured stream is gone from OpenCTI', async () => {
    renderWithTrpc(<OpenctiStreamWarningBanner />, { answers: answers(true) });

    expect(await screen.findByText(MISSING_STREAM)).toBeTruthy();
  });

  it('should never ask for the streams of a reader who cannot manage security, and warn them of nothing', async () => {
    const { calls, container } = renderWithTrpc(<OpenctiStreamWarningBanner />, { answers: answers(false) });

    await waitFor(() => expect(calls.map((call) => call.path)).toContain('opencti.getSettings'));
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });

    expect(calls.map((call) => call.path)).not.toContain('opencti.listStreams');
    expect(container.textContent).not.toContain(MISSING_STREAM);
  });
});
