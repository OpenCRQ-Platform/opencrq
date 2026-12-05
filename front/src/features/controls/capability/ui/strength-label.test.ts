import { i18n } from '@lingui/core';
import { beforeAll, describe, expect, it } from 'vitest';
import { namedRungScale, strengthLabel, strengthLabelOf } from './strength-label';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

describe('strengthLabel', () => {
  it('should name the rungs of the post-quantum control by its own rung names', () => {
    expect(['L0', 'L1', 'L2', 'L3'].map(strengthLabelOf('PQC'))).toEqual([
      'Absent',
      'Hybrid offered',
      'Hybrid offered, and exported backups protected',
      'Hybrid enforced',
    ]);
  });

  it('should keep the generic names for a control without names of its own, or no control', () => {
    expect(strengthLabel('L2', 'EDR')).toBe('Intermediate');
    expect(strengthLabel('L1')).toBe('Basic');
    expect(strengthLabel('L3', null)).toBe('Master');
  });
});

describe('namedRungScale', () => {
  it('should lay the post-quantum rungs lowest first, saying which leave sessions recordable', () => {
    const scale = namedRungScale('PQC');

    expect(scale?.map(({ rung, name }) => `${rung} ${name}`)).toEqual([
      'L0 Absent',
      'L1 Hybrid offered',
      'L2 Hybrid offered, and exported backups protected',
      'L3 Hybrid enforced',
    ]);
    expect(scale?.[1].meaning).toMatch(/classical is still allowed, so the sessions that fall back to it stay recordable/);
    expect(scale?.[3].meaning).toMatch(/^Classical key exchange is refused/);
  });

  it('should give no scale for a control without names of its own', () => {
    expect(namedRungScale('EDR')).toBeNull();
    expect(namedRungScale(null)).toBeNull();
  });
});
