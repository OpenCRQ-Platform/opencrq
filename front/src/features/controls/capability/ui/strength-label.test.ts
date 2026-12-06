import { i18n } from '@lingui/core';
import { beforeAll, describe, expect, it } from 'vitest';
import type { NamedRungs } from '../utils/named-rungs-utils';
import { namedRungScale, strengthLabel, strengthLabelOf } from './strength-label';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

const KEY_EXCHANGE: NamedRungs = {
  L0: { name: 'Absent', meaning: 'Classical key exchange only.' },
  L1: { name: 'Hybrid offered, classical fallback accepted', meaning: 'Servers propose the hybrid exchange.' },
  L2: { name: 'Hybrid offered, classical fallback limited to listed legacy clients', meaning: 'Only listed clients fall back.' },
  L3: { name: 'Hybrid enforced', meaning: 'Servers refuse classical key exchange.' },
};

describe('strengthLabel', () => {
  it('should name the rungs of a layer by its own level names', () => {
    expect(['L0', 'L1', 'L2', 'L3'].map(strengthLabelOf(KEY_EXCHANGE))).toEqual([
      'Absent',
      'Hybrid offered, classical fallback accepted',
      'Hybrid offered, classical fallback limited to listed legacy clients',
      'Hybrid enforced',
    ]);
  });

  it('should keep the generic names for a control, which names none of its own', () => {
    expect(strengthLabel('L2', null)).toBe('Intermediate');
    expect(strengthLabel('L1')).toBe('Basic');
    expect(strengthLabel('L3', undefined)).toBe('Master');
  });
});

describe('namedRungScale', () => {
  it('should lay a layer\'s levels lowest first, each with what it means', () => {
    const scale = namedRungScale(KEY_EXCHANGE);

    expect(scale?.map(({ rung, name }) => `${rung} ${name}`)).toEqual([
      'L0 Absent',
      'L1 Hybrid offered, classical fallback accepted',
      'L2 Hybrid offered, classical fallback limited to listed legacy clients',
      'L3 Hybrid enforced',
    ]);
    expect(scale?.[3].meaning).toBe('Servers refuse classical key exchange.');
  });

  it('should give no scale for a control', () => {
    expect(namedRungScale(null)).toBeNull();
  });
});
