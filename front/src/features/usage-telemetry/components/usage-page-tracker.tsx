import type { FunctionComponent } from 'react';
import { usePageTracking } from '../hooks/use-page-tracking';

/** Mounted under the signed-in layout only, so the sign-in and join pages are never counted. */
export const UsagePageTracker: FunctionComponent = () => {
  usePageTracking();
  return null;
};
