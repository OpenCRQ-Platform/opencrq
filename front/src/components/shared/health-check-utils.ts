/** The version this bundle was built as: only the image build sets it, so a dev server compares nothing. */
export const BUNDLE_VERSION: string | undefined = import.meta.env.VITE_APP_VERSION || undefined;

export interface NewVersionNoticeState {
  /** The server version the notice on record was raised for, null when none is. */
  noticeVersion: string | null,
  noticeOpen: boolean,
  /** The server version whose notice the reader closed, null when none. */
  closedVersion: string | null,
  otherToastOpen: boolean,
}

/**
 * Whether the server's version calls for raising the new version notice now. The toaster shows one
 * toast at a time: a notice another toast pushed off comes back once nothing else is on screen, so
 * two persistent toasts never take turns, while a notice the reader closed stays closed for its
 * version.
 */
export const raisesNewVersionNotice = (bundleVersion: string | undefined, serverVersion: string, state: NewVersionNoticeState): boolean => {
  if (bundleVersion === undefined || serverVersion === bundleVersion || serverVersion === state.closedVersion) {
    return false;
  }
  if (state.noticeVersion !== serverVersion) {
    return true;
  }
  return !state.noticeOpen && !state.otherToastOpen;
};
