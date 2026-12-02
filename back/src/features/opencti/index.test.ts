import { describe, expect, it, vi } from 'vitest';
import type { Engine } from '../../engines/engines-manager';

const state = vi.hoisted(() => {
  const engines: Array<Engine> = [];
  const consumersStopped: { resolve: () => void } = { resolve: () => {} };
  return { engines, consumersStopped };
});

vi.mock('../features-manager', () => ({
  registerFeature: ({ activate }: { activate: (signal: AbortSignal) => void }) => activate(new AbortController().signal),
}));
vi.mock('../../engines/engines-manager', () => ({
  registerEngine: (engine: Engine) => {
    state.engines.push(engine);
    return {};
  },
}));
vi.mock('./opencti-connector-manager', () => ({
  startAll: vi.fn(),
  whenAllConsumersStopped: () => new Promise<void>((resolve) => {
    state.consumersStopped.resolve = resolve;
  }),
}));

await import('./index');
const [engine] = state.engines;

describe('the OpenCTI engine', () => {
  it('should finish stopping only once every Live Stream consumer has, its final flush included', async () => {
    const handler = await engine.start(new AbortController().signal);

    let stopping = true;
    const stopped = Promise.resolve(handler.onEnginesStopping?.()).then(() => {
      stopping = false;
    });
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    expect(stopping).toBe(true);

    state.consumersStopped.resolve();
    await stopped;
    expect(stopping).toBe(false);
  });
});
