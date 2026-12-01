import type { Feature } from '../features-manager';
import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  registered: [] as Array<Feature>,
  requestRemoteEntitlement: vi.fn(),
}));

vi.mock('../../utils/logger', () => ({ createLogger: () => ({ logTrace: vi.fn(), logFromError: vi.fn() }) }));
vi.mock('../../engines/db', () => ({ dbEngine: {} }));
vi.mock('../../engines/engines-manager', () => ({ registerEngine: () => {} }));
vi.mock('../features-manager', () => ({ registerFeature: (feature: Feature) => mocks.registered.push(feature) }));
vi.mock('./edition-license', () => ({ loadInstalledFiligranLicense: vi.fn() }));
vi.mock('./entitlement-ipc', () => ({
  onRemoteEntitlement: () => () => {},
  requestRemoteEntitlement: mocks.requestRemoteEntitlement,
}));

describe('edition feature activation', () => {
  it('asks the parent for the remote entitlement once it listens for relayed grants, so a process started after the grant still hears it', async () => {
    const order: Array<string> = [];
    const on = vi.spyOn(process, 'on').mockImplementation((event) => {
      order.push(`on:${String(event)}`);
      return process;
    });
    mocks.requestRemoteEntitlement.mockImplementation(() => order.push('request'));
    await import('./edition-feature');
    const edition = mocks.registered.find(({ key }) => key === 'edition');

    edition?.activate(new AbortController().signal);
    on.mockRestore();

    expect(order.indexOf('on:message')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('request')).toBeGreaterThan(order.indexOf('on:message'));
    expect(mocks.requestRemoteEntitlement).toHaveBeenCalledOnce();
  });
});
