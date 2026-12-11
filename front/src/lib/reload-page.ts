import { clientReportQueue } from '../stores/client-report-queue';

// A page holding unsaved input asks "Leave site?" before it reloads, and one its reader kept reports
// again. Long enough for the new document to replace one that is leaving.
const KEPT_PAGE_AFTER_MS = 10_000;

/** Reloads the page, reporting nothing that fails while it unloads. */
export const reloadPage = (): void => {
  clientReportQueue.pauseReports();
  // eslint-disable-next-line no-restricted-syntax -- the one reload, behind the paused reports
  window.location.reload();
  setTimeout(() => clientReportQueue.resumeReports(), KEPT_PAGE_AFTER_MS);
};
