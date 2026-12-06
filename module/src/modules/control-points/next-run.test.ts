import { describe, expect, it } from 'vitest';
import { nextRunOf } from './next-run';

const OPEN = { start: null, end: null };
const at = (iso: string) => new Date(iso);

describe('nextRunOf', () => {
  it('should give the next Monday at 06:00 for a weekly recurrence read on a Wednesday', () => {
    expect(nextRunOf('0 0 6 * * 1', OPEN, at('2026-12-02T10:00:00Z'))).toEqual(at('2026-12-07T06:00:00Z'));
  });

  it('should give today when the time of day is still ahead', () => {
    expect(nextRunOf('0 30 14 * * *', OPEN, at('2026-12-02T10:00:00Z'))).toEqual(at('2026-12-02T14:30:00Z'));
  });

  it('should give tomorrow when the time of day has passed', () => {
    expect(nextRunOf('0 30 14 * * *', OPEN, at('2026-12-02T15:00:00Z'))).toEqual(at('2026-12-03T14:30:00Z'));
  });

  it('should read day names, ranges, lists and steps', () => {
    expect(nextRunOf('0 0 9 * * MON-FRI', OPEN, at('2026-12-05T10:00:00Z'))).toEqual(at('2026-12-07T09:00:00Z'));
    expect(nextRunOf('0 0 9 1,15 * ?', OPEN, at('2026-12-02T10:00:00Z'))).toEqual(at('2026-12-15T09:00:00Z'));
    expect(nextRunOf('0 */20 * * * *', OPEN, at('2026-12-02T10:05:00Z'))).toEqual(at('2026-12-02T10:20:00Z'));
  });

  it('should read 7 as Sunday', () => {
    expect(nextRunOf('0 0 8 * * 7', OPEN, at('2026-12-02T10:00:00Z'))).toEqual(at('2026-12-06T08:00:00Z'));
  });

  it('should wait for the start of the recurrence', () => {
    expect(nextRunOf('0 0 6 * * *', { start: at('2027-01-10T00:00:00Z'), end: null }, at('2026-12-02T10:00:00Z'))).toEqual(at('2027-01-10T06:00:00Z'));
  });

  it('should give none once the recurrence has ended', () => {
    expect(nextRunOf('0 0 6 * * *', { start: null, end: at('2026-12-02T00:00:00Z') }, at('2026-12-02T10:00:00Z'))).toBeNull();
  });

  it('should give none for no recurrence or one it cannot read', () => {
    expect(nextRunOf(null, OPEN, at('2026-12-02T10:00:00Z'))).toBeNull();
    expect(nextRunOf('0 6 * * 1', OPEN, at('2026-12-02T10:00:00Z'))).toBeNull();
    expect(nextRunOf('0 0 6 ? * 6L', OPEN, at('2026-12-02T10:00:00Z'))).toBeNull();
    expect(nextRunOf('0 0 25 * * *', OPEN, at('2026-12-02T10:00:00Z'))).toBeNull();
  });
});
