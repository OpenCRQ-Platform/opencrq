import { describe, expect, it } from 'vitest';
import { blastThresholdSearchSchema } from './blast-radius-threshold-search';
import { DEFAULT_BLAST_THRESHOLD, normalizeBlastThreshold, resolveBlastThreshold } from './blast-radius-threshold-utils';

describe('normalizeBlastThreshold', () => {
  it('should keep each strength once, in the canonical order, and drop what is no strength', () => {
    expect(normalizeBlastThreshold(['important', 'critical', 'important', 'huge', 3])).toEqual(['critical', 'important']);
  });

  it('should keep nothing when nothing is kept', () => {
    expect(normalizeBlastThreshold([])).toEqual([]);
  });
});

describe('resolveBlastThreshold', () => {
  it('should start on Critical and Important alone, never on a weaker strength', () => {
    expect(DEFAULT_BLAST_THRESHOLD).toEqual(['critical', 'important']);
    expect(resolveBlastThreshold(undefined)).toEqual(['critical', 'important']);
  });

  it('should honour the strengths of the address', () => {
    expect(resolveBlastThreshold(['important', 'critical', 'minor'])).toEqual(['critical', 'important', 'minor']);
  });

  it('should honour an address keeping nothing', () => {
    expect(resolveBlastThreshold([])).toEqual([]);
  });
});

describe('blastThresholdSearchSchema', () => {
  it('should leave an absent threshold undefined, which is not none kept', () => {
    expect(blastThresholdSearchSchema.parse({}).threshold).toBeUndefined();
  });

  it('should read the strengths of an address', () => {
    expect(blastThresholdSearchSchema.parse({ threshold: ['critical', 'important', 'unknown'] }).threshold).toEqual(['critical', 'important', 'unknown']);
  });

  it('should read an empty threshold as none kept', () => {
    expect(blastThresholdSearchSchema.parse({ threshold: [] }).threshold).toEqual([]);
  });

  it.each([['critical'], [['huge']], [42]])('should read the malformed %j as absent', (threshold) => {
    expect(blastThresholdSearchSchema.parse({ threshold }).threshold).toBeUndefined();
  });
});
