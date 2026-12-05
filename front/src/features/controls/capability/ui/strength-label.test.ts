import { i18n } from '@lingui/core';
import { beforeAll, describe, expect, it } from 'vitest';
import { strengthLabel, strengthLabelOf } from './strength-label';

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
