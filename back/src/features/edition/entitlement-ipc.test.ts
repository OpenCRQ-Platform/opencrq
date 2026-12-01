import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RemoteEntitlement } from './entitlement-ipc';

vi.mock('../../utils/logger', () => ({ createLogger: () => ({ logFromError: vi.fn(), logTrace: vi.fn() }) }));

const { createRemoteEntitlementMemory, onRemoteEntitlementRequest, relayEntitlements, requestRemoteEntitlement } = await import('./entitlement-ipc');

const grant = (expiresAt: number, slot?: 'local' | 'remote'): RemoteEntitlement => ({ expiresAt, licenseExpiresAt: null, licenseType: null, slot });

describe('requestRemoteEntitlement', () => {
  const originalSend = process.send;

  afterEach(() => {
    process.send = originalSend;
  });

  it('asks the parent process for the remote entitlement', () => {
    const send = vi.fn();
    process.send = send;

    requestRemoteEntitlement();

    expect(send).toHaveBeenCalledExactlyOnceWith({ type: 'entitlement-request' });
  });

  it('does nothing in a process that has no parent', () => {
    process.send = undefined;

    expect(() => requestRemoteEntitlement()).not.toThrow();
  });

  it('does not throw when the channel to the parent is closed', () => {
    process.send = () => {
      throw new Error('channel closed');
    };

    expect(() => requestRemoteEntitlement()).not.toThrow();
  });
});

describe('onRemoteEntitlementRequest', () => {
  it('answers a request, and only a request', () => {
    const requested = vi.fn();
    const listener = onRemoteEntitlementRequest(requested);

    listener({ type: 'entitlement', expiresAt: 1, licenseExpiresAt: null, licenseType: null });
    listener({ type: 'entitlement-granted', expiresAt: 1, licenseExpiresAt: null, licenseType: null });
    listener('entitlement-request');
    listener(null);
    expect(requested).not.toHaveBeenCalled();

    listener({ type: 'entitlement-request' });
    expect(requested).toHaveBeenCalledOnce();
  });

  it('survives a handler that throws, which would otherwise be an uncaught exception', () => {
    const listener = onRemoteEntitlementRequest(() => {
      throw new Error('send failed');
    });

    expect(() => listener({ type: 'entitlement-request' })).not.toThrow();
  });
});

describe('createRemoteEntitlementMemory', () => {
  it('has nothing to replay before a grant was published', () => {
    expect(createRemoteEntitlementMemory().replayTo('worker')).toBeUndefined();
  });

  it('replays the last remote grant to a process other than the one that published it', () => {
    const memory = createRemoteEntitlementMemory();
    memory.remember('http', grant(100));
    memory.remember('http', grant(200, 'remote'));

    expect(memory.replayTo('worker')).toEqual(grant(200, 'remote'));
  });

  it('gives nothing back to the process that registered, whose own registration is the answer its gates wait for', () => {
    const memory = createRemoteEntitlementMemory();
    memory.remember('http', grant(100));

    expect(memory.replayTo('http')).toBeUndefined();
  });

  it('does not remember a local license, which every process reads itself', () => {
    const memory = createRemoteEntitlementMemory();
    memory.remember('http', grant(100));
    memory.remember('http', grant(500, 'local'));

    expect(memory.replayTo('worker')).toEqual(grant(100));
  });

  it('replays a revoked grant as such: the child fails closed instead of keeping an older entitlement', () => {
    const memory = createRemoteEntitlementMemory();
    memory.remember('http', grant(100));
    memory.remember('http', grant(0));

    expect(memory.replayTo('worker')).toEqual(grant(0));
  });
});

describe('relayEntitlements', () => {
  type FakeChild = EventEmitter & { connected: boolean, send: ReturnType<typeof vi.fn> };

  const fakeChild = (): FakeChild => Object.assign(new EventEmitter(), { connected: true, send: vi.fn() });

  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test double: the relay only uses `on`, `connected` and `send`
  const asChild = (child: FakeChild) => child as unknown as ChildProcess;

  /** The parent with its two children, the way the process manager wires them. */
  const parentWith = () => {
    const memory = createRemoteEntitlementMemory();
    const children = new Map<string, FakeChild>([['http', fakeChild()], ['worker', fakeChild()]]);
    const siblings = () => [...children].map(([name, child]): [string, ChildProcess] => [name, asChild(child)]);
    for (const [name, child] of children) {
      relayEntitlements(asChild(child), name, memory, siblings);
    }
    return children;
  };

  const published = (expiresAt: number) => ({ type: 'entitlement-granted', expiresAt, licenseExpiresAt: null, licenseType: null });
  const relayed = (expiresAt: number) => ({ type: 'entitlement', expiresAt, licenseExpiresAt: null, licenseType: null });
  const request = { type: 'entitlement-request' };

  it('relays a published grant to the siblings, and not back to the process that published it', () => {
    const { http, worker } = Object.fromEntries(parentWith());

    http.emit('message', published(100));

    expect(worker.send).toHaveBeenCalledExactlyOnceWith(relayed(100));
    expect(http.send).not.toHaveBeenCalled();
  });

  it('replays the last grant to a process that asks for it after the grant was published', () => {
    const { http, worker } = Object.fromEntries(parentWith());
    http.emit('message', published(100));
    worker.send.mockClear();

    worker.emit('message', request);

    expect(worker.send).toHaveBeenCalledExactlyOnceWith(relayed(100));
  });

  it('answers a request with nothing while no grant was published, the relay then reaching the process once it comes', () => {
    const { http, worker } = Object.fromEntries(parentWith());

    worker.emit('message', request);
    expect(worker.send).not.toHaveBeenCalled();

    http.emit('message', published(100));
    expect(worker.send).toHaveBeenCalledExactlyOnceWith(relayed(100));
  });

  it('gives the process that registered nothing back when it asks', () => {
    const { http } = Object.fromEntries(parentWith());
    http.emit('message', published(100));

    http.emit('message', request);

    expect(http.send).not.toHaveBeenCalled();
  });

  it('replays the latest grant, not the first', () => {
    const { http, worker } = Object.fromEntries(parentWith());
    http.emit('message', published(100));
    http.emit('message', published(200));
    worker.send.mockClear();

    worker.emit('message', request);

    expect(worker.send).toHaveBeenCalledExactlyOnceWith(relayed(200));
  });
});
