import type { FunctionComponent } from 'react';
import { usePageTracking } from '../hooks/use-page-tracking';

export const UsagePageTracker: FunctionComponent = () => {
  usePageTracking();
  return null;
};
