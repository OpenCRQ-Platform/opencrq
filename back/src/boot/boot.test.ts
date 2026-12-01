import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RELEASE_FENCED_EXIT_CODE } from '../utils/release-fence';

const mocks = vi.hoisted(() => ({
  start: vi.fn(),
  markProcessRunning: vi.fn(),
  fenced: false,
}));

vi.mock('../config', () => ({ config: () => ({ inDev: false }) }));
vi.mock('../engines/engines-manager', () => ({
  listEngines: () => [{ key: 'db', start: mocks.start }],
  sealEngineRegistration: vi.fn(),
}));
vi.mock('../features', () => ({ listFeatures: () => [] }));
vi.mock('../features/feature-flags/feature-flags', () => ({ isFeatureEnabled: () => true }));
vi.mock('../utils/health-check', () => ({ sendHealthStatus: vi.fn() }));
vi.mock('../utils/logger', () => ({
  createLogger: () => ({ logTrace: vi.fn(), logError: vi.fn(), logFromError: vi.fn(), logFromFatalError: vi.fn() }),
}));
vi.mock('../utils/platform-version', () => ({ platformVersion: () => 'test' }));
vi.mock('../utils/pg-connection', () => ({
  markProcessRunning: mocks.markProcessRunning,
  isProcessFenced: () => mocks.fenced,
}));

const { boot } = await import('./boot');

const settled = () => new Promise((resolve) => {
  setImmediate(resolve);
});

// boot() listens on the process for its signals and failures: each test removes what it added.
const PROCESS_EVENTS = ['uncaughtException', 'unhandledRejection', 'SIGTERM', 'SIGINT', 'message'] as const;
let listenersBefore: Map<string, Array<unknown>>;

describe('the boot of a process', () => {
  beforeEach(() => {
    mocks.start.mockReset();
    mocks.markProcessRunning.mockReset();
    mocks.fenced = false;
    listenersBefore = new Map(PROCESS_EVENTS.map((event) => [event, process.listeners(event)]));
  });

  afterEach(() => {
    for (const event of PROCESS_EVENTS) {
      const before = listenersBefore.get(event) ?? [];
      for (const listener of process.listeners(event)) {
        if (!before.includes(listener)) {
          process.removeListener(event, listener);
        }
      }
    }
    vi.restoreAllMocks();
  });

  it('should mark the process running once its engines have started, so the fence stops it from then on', async () => {
    mocks.start.mockResolvedValue({});

    boot();
    await settled();

    expect(mocks.markProcessRunning).toHaveBeenCalledTimes(1);
  });

  it('should not mark a process whose engines failed to start, which the boot reports itself', async () => {
    mocks.start.mockRejectedValue(new Error('refused'));

    boot();
    await settled();

    expect(mocks.markProcessRunning).not.toHaveBeenCalled();
  });

  it('should exit with the fenced code once a stop it was fenced into went through', async () => {
    mocks.start.mockResolvedValue({});
    const exited = new Promise<number | undefined>((resolve) => {
      vi.spyOn(process, 'exit').mockImplementation((code) => {
        resolve(typeof code === 'number' ? code : undefined);
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- process.exit never returns; the stub only records the code, and a throw would surface as an unhandled rejection of the stop
        return undefined as never;
      });
    });
    boot();
    await settled();
    mocks.fenced = true;

    process.emit('SIGTERM');

    await expect(exited).resolves.toBe(RELEASE_FENCED_EXIT_CODE);
  });
});
