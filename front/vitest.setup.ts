import { i18n } from '@lingui/core';
import { afterAll, vi } from 'vitest';
import type { PrototypeSnapshot } from './prototype-snapshot';
import { restorePrototypes, snapshotPrototypes } from './prototype-snapshot';

// A worker shares its module registry across the files it runs: a `vi.mock` of one file would stay
// bound inside every module it loaded, and a module-level store would carry its state over. Each
// file starts from a fresh registry instead.
vi.resetModules();

const SNAPSHOT_KEY = Symbol.for('opencrq.vitest.domPrototypeSnapshot');

// The setup file runs again for every file of the worker, so the snapshot is taken by the first one only.
const readSnapshot = (prototypes: Array<object>): PrototypeSnapshot => {
  const existing: unknown = Reflect.get(globalThis, SNAPSHOT_KEY);
  if (existing instanceof Map) {
    return existing;
  }
  const snapshot = snapshotPrototypes(prototypes);
  Reflect.set(globalThis, SNAPSHOT_KEY, snapshot);
  return snapshot;
};

// jsdom is shared by the files of a worker too. A test that redefines `clientWidth` or assigns
// `scrollIntoView` on the DOM prototypes without putting them back would hand its fake to every file
// run after it, so what a file added, changed or deleted on them is undone once it ends. `navigator`
// is among them because `userEvent.setup()` installs a getter-only `clipboard` there and removes it
// only from global hooks, which `globals: false` never registers.
if (typeof Element !== 'undefined' && typeof HTMLElement !== 'undefined') {
  const snapshot = readSnapshot([Element.prototype, HTMLElement.prototype, navigator]);

  afterAll(() => {
    restorePrototypes(snapshot);
  });
}

// The i18n instance comes from a dependency, which the fresh registry does not reload: a file that ends in
// French would hand that language to the next one.
afterAll(() => {
  i18n.loadAndActivate({ locale: 'en', messages: {} });
});

const isStorage = (value: unknown): value is Storage =>
  typeof value === 'object'
  && value !== null
  && 'getItem' in value
  && typeof value.getItem === 'function';

const readProperty = (source: unknown, key: string): unknown =>
  (typeof source === 'object' && source !== null ? Reflect.get(source, key) : undefined);

const jsdomWindow = readProperty(Reflect.get(globalThis, 'jsdom'), 'window');

for (const key of ['localStorage', 'sessionStorage'] as const) {
  const jsdomStorage = readProperty(jsdomWindow, key);

  if (!isStorage(Reflect.get(globalThis, key)) && isStorage(jsdomStorage)) {
    Object.defineProperty(globalThis, key, {
      configurable: true,
      enumerable: true,
      get: () => jsdomStorage,
    });
  }
}
