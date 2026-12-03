/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { FunctionComponent } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TrpcAnswers } from '../../providers/trpc-test-harness';
import { createTrpcTestClient, TrpcTestProviders } from '../../providers/trpc-test-harness';
import { useCrqSimulationOrchestrator } from './use-crq-simulation-orchestrator';

const toast = vi.fn();

vi.mock('../../lib/toast', async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  useToast: () => ({ toast }),
}));

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
  toast.mockClear();
});

const RunControl: FunctionComponent = () => {
  const { onRun } = useCrqSimulationOrchestrator('scenario-1');
  return <button type="button" onClick={onRun}>Run CRQ</button>;
};

/** A scenario never simulated, whose every run fails. */
const neverSimulated = (enqueue: unknown): TrpcAnswers => ({
  'crqIndicators.getLatestRun': null,
  'crqIndicators.getActiveSimulation': { jobId: null },
  'crqIndicators.enqueueSimulation': enqueue,
  'jobs.getJob': (input: { id: string }) => ({ id: input.id, status: 'dlq', enqueuedAt: '2026-11-25T10:00:00.000Z', startedAt: null }),
});

const renderControl = (answers: TrpcAnswers) => {
  const { trpcClient, calls } = createTrpcTestClient(answers);
  render(<TrpcTestProviders trpcClient={trpcClient}><RunControl /></TrpcTestProviders>);
  return calls;
};

describe('useCrqSimulationOrchestrator', () => {
  it('raises no toast when the first run it starts by itself fails', async () => {
    const calls = renderControl(neverSimulated({ jobId: 'job-auto' }));

    await waitFor(() => expect(calls.some((call) => call.path === 'jobs.getJob')).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(calls.find((call) => call.path === 'crqIndicators.enqueueSimulation')?.input).toEqual({ riskScenarioId: 'scenario-1', onlyIfNoRun: true });
    expect(toast).not.toHaveBeenCalled();
  });

  it('raises no toast when the first run cannot even be enqueued', async () => {
    const calls = renderControl(neverSimulated(() => {
      throw new Error('no actor was admitted for this outcome');
    }));

    await waitFor(() => expect(calls.some((call) => call.path === 'crqIndicators.enqueueSimulation')).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(toast).not.toHaveBeenCalled();
  });

  it('asks the reader to try again when a run they started fails', async () => {
    let enqueued = 0;
    const calls = renderControl(neverSimulated(() => {
      enqueued += 1;
      return { jobId: `job-${enqueued}` };
    }));
    await waitFor(() => expect(calls.some((call) => call.path === 'jobs.getJob')).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: 'Run CRQ' }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Simulation failed. Please try again.' })));
  });
});
