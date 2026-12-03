import { describe, expect, it } from 'vitest';
import type { NewVersionNoticeState } from './health-check-utils';
import { raisesNewVersionNotice } from './health-check-utils';

const NONE: NewVersionNoticeState = { noticeVersion: null, noticeOpen: false, closedVersion: null, otherToastOpen: false };

describe('raisesNewVersionNotice', () => {
  it('should raise the notice when the server runs another version than the bundle', () => {
    expect(raisesNewVersionNotice('0.261201.0', '0.261202.0', NONE)).toBe(true);
  });

  it('should raise nothing while the server runs the bundle\'s version', () => {
    expect(raisesNewVersionNotice('0.261201.0', '0.261201.0', NONE)).toBe(false);
  });

  it('should compare nothing for a bundle built without a version', () => {
    expect(raisesNewVersionNotice(undefined, '0.0.0-dev', NONE)).toBe(false);
    expect(raisesNewVersionNotice(undefined, '0.261202.0', NONE)).toBe(false);
  });

  it('should raise the notice once per server version while it stays on screen', () => {
    expect(raisesNewVersionNotice('0.261201.0', '0.261202.0', { ...NONE, noticeVersion: '0.261202.0', noticeOpen: true })).toBe(false);
  });

  it('should raise the notice again for a newer server version, even over another toast', () => {
    expect(raisesNewVersionNotice('0.261201.0', '0.261203.0', { ...NONE, noticeVersion: '0.261202.0', noticeOpen: true, otherToastOpen: true })).toBe(true);
  });

  it('should bring back a notice another toast pushed off, once nothing else is on screen', () => {
    const pushedOff = { ...NONE, noticeVersion: '0.261202.0', noticeOpen: false };
    expect(raisesNewVersionNotice('0.261201.0', '0.261202.0', { ...pushedOff, otherToastOpen: true })).toBe(false);
    expect(raisesNewVersionNotice('0.261201.0', '0.261202.0', pushedOff)).toBe(true);
  });

  it('should keep a notice the reader closed closed for its version, and raise it for the next one', () => {
    const closed = { ...NONE, closedVersion: '0.261202.0' };
    expect(raisesNewVersionNotice('0.261201.0', '0.261202.0', closed)).toBe(false);
    expect(raisesNewVersionNotice('0.261201.0', '0.261203.0', closed)).toBe(true);
  });
});
