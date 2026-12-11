import type { FunctionComponent } from 'react';
import { usePageTracking } from '../hooks/use-page-tracking';

/** Mounted under the signed-in layout only: the sign-in and join pages are never counted, and `back` refuses a count from anyone not signed in. */
export const UsagePageTracker: FunctionComponent = () => {
  usePageTracking();
  return null;
};
