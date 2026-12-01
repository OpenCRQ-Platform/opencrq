import type { CounterSeriesName } from './usage-series';
import type { UsageTelemetryStorage } from './usage-storage';

export interface CountDeps {
  isEnabled: () => boolean,
  storage: () => UsageTelemetryStorage,
  onError: (error: unknown, series: CounterSeriesName) => void,
}

export type Count = (series: CounterSeriesName) => void;

/**
 * Adds one to a series' row of the current UTC day. Never rejects and is not awaited: a failed
 * write is reported to `onError`, since an unhandled rejection would stop the process.
 */
export const createCount = ({ isEnabled, storage, onError }: CountDeps): Count => (series) => {
  try {
    if (!isEnabled()) {
      return;
    }
    storage().increment(series).catch((error: unknown) => onError(error, series));
  } catch (error) {
    onError(error, series);
  }
};
