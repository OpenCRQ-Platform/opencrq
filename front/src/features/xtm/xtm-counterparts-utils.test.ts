import { describe, expect, it } from 'vitest';
import { chunkCounterpartKeys, combineCounterpartLookups } from './xtm-counterparts-utils';

const stixId = (index: number) => `intrusion-set--${index.toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`;
const encodedLength = (keys: ReadonlyArray<string>) => encodeURIComponent(JSON.stringify(keys)).length;

describe('chunkCounterpartKeys', () => {
  it('keeps a short list in one lookup', () => {
    expect(chunkCounterpartKeys(['CVE-2024-0001', 'CVE-2024-0002'])).toEqual([['CVE-2024-0001', 'CVE-2024-0002']]);
  });

  it('reads nothing for no key', () => {
    expect(chunkCounterpartKeys([])).toEqual([]);
  });

  it('splits the 320 threats of a scenario into lookups that each fit a URL, in order, losing none', () => {
    const keys = Array.from({ length: 320 }, (_, index) => stixId(index));
    const chunks = chunkCounterpartKeys(keys);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.flat()).toEqual(keys);
    for (const chunk of chunks) {
      expect(encodedLength(chunk)).toBeLessThanOrEqual(2100);
    }
  });

  it('never puts more than 100 keys in one lookup, however short they are', () => {
    const keys = Array.from({ length: 250 }, (_, index) => `T${String(index).padStart(4, '0')}`);
    const chunks = chunkCounterpartKeys(keys);
    expect(chunks.map((chunk) => chunk.length)).toEqual([100, 100, 50]);
  });

  it('gives a key longer than the budget a lookup of its own', () => {
    const long = 'a'.repeat(3000);
    expect(chunkCounterpartKeys(['a', long, 'b'])).toEqual([['a'], [long], ['b']]);
  });
});

describe('combineCounterpartLookups', () => {
  const answered = (counterparts: Array<string>, unavailable: Array<string> = []) => ({ data: { counterparts, unavailable }, isError: false });
  const pending = { data: undefined, isError: false };

  it('answers nothing while one lookup is still pending, so no reader acts on the first lookup back', () => {
    expect(combineCounterpartLookups([answered(['low-score threat']), pending])).toEqual({ data: undefined, isError: false });
  });

  it('merges every lookup once all have answered, each unavailable product once', () => {
    expect(combineCounterpartLookups([answered(['a'], ['openaev']), answered(['b'], ['openaev'])])).toEqual({
      data: { counterparts: ['a', 'b'], unavailable: ['openaev'] },
      isError: false,
    });
  });

  it('reports a failure of any lookup, with no partial answer', () => {
    expect(combineCounterpartLookups([answered(['a']), { data: undefined, isError: true }])).toEqual({ data: undefined, isError: true });
  });

  it('answers nothing when there is no key to look up', () => {
    expect(combineCounterpartLookups([])).toEqual({ data: undefined, isError: false });
  });
});
