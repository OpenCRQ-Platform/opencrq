import { Box, Server } from 'lucide-react';
import { afterEach, describe, expect, it } from 'vitest';
import type { GraphEntityType } from './graph-entity-types';
import { entityScaleStep, entityWeight, graphEntityType, registerGraphEntityType, resolveEntity, stepWeight } from './graph-entity-types';

interface Machine {
  name: string,
  kind?: 'server',
  level: string | null,
  size: string | null,
}

const STEPS = [{ value: 'high', label: 'High' }, { value: 'low', label: 'Low' }];

const machineType = (overrides: Partial<GraphEntityType<Machine>> = {}): GraphEntityType<Machine> => ({
  key: 'test-machine',
  label: () => 'Machine',
  countLabel: (count) => `${count} machines`,
  look: { shape: 'disc', icon: Box, glyph: [], color: '#111111' },
  subtype: (data) => (data.kind === 'server' ? { key: 'server', label: 'Server', look: { icon: Server, color: '#222222' } } : { key: 'other', label: 'Other machine', look: {} }),
  text: (data) => ({ name: data.name }),
  ring: { id: 'level', label: () => 'Level', valueOf: (data) => data.level, steps: () => STEPS },
  facts: () => [],
  sizeBy: [{ id: 'size', label: () => 'Size', valueOf: (data) => data.size, steps: () => STEPS }],
  ...overrides,
});

const machine = (data: Partial<Machine> = {}): { type: string, data: Machine } => ({
  type: 'test-machine',
  data: { name: 'web-01', level: 'high', size: 'low', ...data },
});

const cleanups: Array<() => void> = [];
const register = (type: GraphEntityType<Machine>): void => {
  cleanups.push(registerGraphEntityType(type));
};

afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
});

describe('registerGraphEntityType', () => {
  it('finds a type by its key until it is removed', () => {
    const remove = registerGraphEntityType(machineType());
    expect(graphEntityType('test-machine')?.label()).toBe('Machine');
    remove();
    expect(graphEntityType('test-machine')).toBeUndefined();
  });

  it('replaces a type registered again, and the first removal leaves the replacement in place', () => {
    const removeFirst = registerGraphEntityType(machineType());
    register(machineType({ label: () => 'Host' }));
    removeFirst();
    expect(graphEntityType('test-machine')?.label()).toBe('Host');
  });
});

describe('resolveEntity', () => {
  it('leaves a node of an unknown type, or without data, to the engine', () => {
    register(machineType());
    expect(resolveEntity({ type: 'unknown-type', data: {} })).toBeNull();
    expect(resolveEntity({ type: 'test-machine' })).toBeNull();
  });

  it('lays the subtype look over the type look and names the node by its subtype', () => {
    register(machineType());
    const resolved = resolveEntity(machine({ kind: 'server' }));
    expect(resolved?.look).toMatchObject({ shape: 'disc', icon: Server, color: '#222222' });
    expect(resolved?.name).toBe('web-01');
    expect(resolved?.subtitle).toBe('Server');
  });

  it('takes the subtitle the type writes over its subtype, and the type label without either', () => {
    register(machineType({ subtype: undefined, text: (data) => ({ name: data.name }) }));
    expect(resolveEntity(machine())?.subtitle).toBe('Machine');
    register(machineType({ text: (data) => ({ name: data.name, subtitle: 'Rack 4' }) }));
    expect(resolveEntity(machine({ kind: 'server' }))?.subtitle).toBe('Rack 4');
  });

  it('reads the ring step of the data, none without a value, a known step or a ring', () => {
    register(machineType());
    expect(resolveEntity(machine())?.ring?.label).toBe('High');
    expect(resolveEntity(machine({ level: null }))?.ring).toBeNull();
    expect(resolveEntity(machine({ level: 'unheard-of' }))?.ring).toBeNull();
    register(machineType({ ring: undefined }));
    expect(resolveEntity(machine())?.ring).toBeNull();
  });
});

describe('entityScaleStep', () => {
  it('reads the step of a size scale the type offers, and nothing for one it does not', () => {
    register(machineType());
    expect(entityScaleStep(machine(), 'size')?.value).toBe('low');
    expect(entityScaleStep(machine(), 'weight')).toBeNull();
    expect(entityScaleStep({ type: 'unknown-type', data: {} }, 'size')).toBeNull();
  });
});

describe('stepWeight', () => {
  it('weighs the first step 1 and the last 0, evenly between', () => {
    expect([0, 1, 2, 3].map((index) => stepWeight(index, 4))).toEqual([1, 2 / 3, 1 / 3, 0]);
  });

  it('weighs a step off the scale like the last, and a scale of one step in full', () => {
    expect(stepWeight(-1, 4)).toBe(0);
    expect(stepWeight(0, 1)).toBe(1);
  });
});

describe('entityWeight', () => {
  it('reads the step the node stands on, and weighs no step or no such scale like the lightest', () => {
    register(machineType());

    expect(entityWeight(machine({ size: 'high' }), 'size')).toBe(1);
    expect(entityWeight(machine({ size: 'low' }), 'size')).toBe(0);
    expect(entityWeight(machine({ size: null }), 'size')).toBe(0);
    expect(entityWeight(machine({ size: 'high' }), 'no-such-scale')).toBe(0);
  });
});
