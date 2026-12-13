import { describe, expect, it, vi } from 'vitest';
import { supportingAssetsService } from '../index';

type UpsertContext = Parameters<typeof supportingAssetsService.methods.upsertPushedEvidence>[0];
type WithdrawContext = Parameters<typeof supportingAssetsService.methods.withdrawPushedEvidence>[0];

const failure = new Error('recording failed');

/** The transaction already committed what it returns: only the recording after it is exercised. */
const contextCommitting = <T>(committed: T) => ({
  atomic: () => Promise.resolve(committed),
  eventOrigin: { type: 'client', userId: 'user', tenantId: 'tenant' },
  deps: { findingSources: { recordPushCall: vi.fn(() => Promise.reject(failure)) } },
});

describe('the XTM One push, when recording its call fails', () => {
  it('answers what the push applied and hands the failure over', async () => {
    const answers = [{ source: 'tenable', externalId: 'f-1', supportingAssetId: null, outcome: 'asset_unknown' }];
    const onRecordingFailure = vi.fn();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- a context reduced to what the method reads after its transaction
    const context = contextCommitting({ answers, applied: [] }) as unknown as UpsertContext;

    await expect(supportingAssetsService.methods.upsertPushedEvidence(context, [], onRecordingFailure)).resolves.toBe(answers);
    expect(onRecordingFailure).toHaveBeenCalledWith(failure);
  });

  it('answers what the withdrawal applied and hands the failure over', async () => {
    const withdrawal = { withdrawn: 1, closed: 0, items: [] };
    const onRecordingFailure = vi.fn();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- a context reduced to what the method reads after its transaction
    const context = contextCommitting({ withdrawal, applied: [] }) as unknown as WithdrawContext;

    await expect(supportingAssetsService.methods.withdrawPushedEvidence(context, [], onRecordingFailure)).resolves.toBe(withdrawal);
    expect(onRecordingFailure).toHaveBeenCalledWith(failure);
  });
});
