import { clientReportQueue } from '../stores/client-report-queue';

/** Reloads the page, reporting nothing that fails while it unloads. */
export const reloadPage = (): void => {
  clientReportQueue.ignoreReportsUntilUnload();
  window.location.reload();
};
