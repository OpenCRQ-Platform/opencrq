import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clientReportQueue } from '../stores/client-report-queue';
import { reloadPage } from './reload-page';

beforeEach(() => {
  vi.useFakeTimers();
  // jsdom implements no navigation, and says so on the console.
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('reloadPage', () => {
  it('should pause the reports while the page unloads, and resume them on a page its reader kept', () => {
    const pause = vi.spyOn(clientReportQueue, 'pauseReports');
    const resume = vi.spyOn(clientReportQueue, 'resumeReports');

    reloadPage();
    expect(pause).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(9_999);
    expect(resume).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(resume).toHaveBeenCalledTimes(1);
  });
});
