import { describe, expect, it } from 'vitest';
import { blastThresholdSearchSchema } from './blast-radius-threshold-search';
import { DEFAULT_BLAST_THRESHOLD, normalizeBlastThreshold, parseStoredBlastThreshold, resolveBlastThreshold } from './blast-radius-threshold-utils';

describe('normalizeBlastThreshold', () => {
  it('should keep each strength once, in the canonical order, and drop what is no strength', () => {
    expect(normalizeBlastThreshold(['important', 'critical', 'important', 'huge', 3])).toEqual(['critical', 'important']);
  });

  it('should keep nothing when nothing is kept', () => {
    expect(normalizeBlastThreshold([])).toEqual([]);
  });
});

describe('parseStoredBlastThreshold', () => {
  it('should read a stored list of strengths', () => {
    expect(parseStoredBlastThreshold('["important","critical"]')).toEqual(['critical', 'important']);
  });

  it('should read a stored empty list as none kept', () => {
    expect(parseStoredBlastThreshold('[]')).toEqual([]);
  });

  it.each([null, 'null', '{}', '"critical"', 'not json'])('should read %s as nothing stored', (raw) => {
    expect(parseStoredBlastThreshold(raw)).toBeUndefined();
  });
});

describe('resolveBlastThreshold', () => {
  it('should prefer the address over the stored value', () => {
    expect(resolveBlastThreshold(['critical', 'important', 'minor'], ['critical'])).toEqual(['critical', 'important', 'minor']);
  });

  it('should honour an address keeping nothing', () => {
    expect(resolveBlastThreshold([], ['critical'])).toEqual([]);
  });

  it('should fall back to the stored value when the address names none', () => {
    expect(resolveBlastThreshold(undefined, ['critical'])).toEqual(['critical']);
  });

  it('should fall back to the default when neither is there', () => {
    expect(resolveBlastThreshold(undefined, undefined)).toEqual(DEFAULT_BLAST_THRESHOLD);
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
