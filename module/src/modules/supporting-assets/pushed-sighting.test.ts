import { describe, expect, it } from 'vitest';
import { pushedSighting } from './pushed-sighting';

describe('pushedSighting', () => {
  const now = new Date('2026-12-31T08:00:00Z');

  it('should keep a past date as it is', () => {
    const seen = new Date('2026-12-30T22:15:00Z');
    expect(pushedSighting(seen, now)).toEqual(seen);
  });

  it.each([null, undefined])('should read %s as no sighting', (absent) => {
    expect(pushedSighting(absent, now)).toBeNull();
  });

  it('should drop a date in the future', () => {
    expect(pushedSighting(new Date('2027-06-01T00:00:00Z'), now)).toBeNull();
  });

  it('should read a date a clock skew ahead as now', () => {
    expect(pushedSighting(new Date('2026-12-31T08:00:30Z'), now)).toEqual(now);
  });
});
