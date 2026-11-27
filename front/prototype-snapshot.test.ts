import { describe, expect, it } from 'vitest';
import { restorePrototypes, snapshotPrototypes } from './prototype-snapshot';

const getter = (): number => 1;

const makePrototype = (): Record<PropertyKey, unknown> => {
  const prototype: Record<PropertyKey, unknown> = { kept: 'kept', changed: 'original', deleted: 'deleted' };
  Object.defineProperty(prototype, 'accessor', { configurable: true, get: getter });
  return prototype;
};

describe('restorePrototypes', () => {
  it('deletes a key added after the snapshot', () => {
    const prototype = makePrototype();
    const snapshot = snapshotPrototypes([prototype]);
    prototype.added = 'added';

    restorePrototypes(snapshot);

    expect(Object.hasOwn(prototype, 'added')).toBe(false);
  });

  it('restores a changed value and a redefined accessor', () => {
    const prototype = makePrototype();
    const snapshot = snapshotPrototypes([prototype]);
    prototype.changed = 'fake';
    Object.defineProperty(prototype, 'accessor', { configurable: true, value: 42 });

    restorePrototypes(snapshot);

    expect(prototype.changed).toBe('original');
    expect(Object.getOwnPropertyDescriptor(prototype, 'accessor')?.get).toBe(getter);
  });

  it('restores a deleted key', () => {
    const prototype = makePrototype();
    const snapshot = snapshotPrototypes([prototype]);
    Reflect.deleteProperty(prototype, 'deleted');

    restorePrototypes(snapshot);

    expect(Object.getOwnPropertyDescriptor(prototype, 'deleted')).toEqual({ value: 'deleted', writable: true, enumerable: true, configurable: true });
  });

  it('leaves an untouched key as it was', () => {
    const prototype = makePrototype();
    const before = Object.getOwnPropertyDescriptor(prototype, 'kept');
    const snapshot = snapshotPrototypes([prototype]);

    restorePrototypes(snapshot);

    expect(Object.getOwnPropertyDescriptor(prototype, 'kept')).toEqual(before);
  });
});
