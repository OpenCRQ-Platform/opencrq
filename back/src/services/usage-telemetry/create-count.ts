import type { CounterSeriesName, LabelledCounterSeriesName } from './usage-series';
import type { IncrementOptions, UsageTelemetryStorage } from './usage-storage';

export interface CountDeps {
  isEnabled: () => boolean,
  storage: () => UsageTelemetryStorage,
  onError: (error: unknown, series: CounterSeriesName) => void,
}

/** A labelled series is counted under a label and any other without one, so a row can never miss or invent its label. */
export interface Count {
  (series: Exclude<CounterSeriesName, LabelledCounterSeriesName>): void,
  (series: LabelledCounterSeriesName, options: { label: string, by?: number }): void,
}

/**
 * Adds one (or `options.by`) to a series' row of the current UTC day. Never rejects and is not
 * awaited: a failed write is reported to `onError`, since an unhandled rejection would stop the process.
 */
export const createCount = ({ isEnabled, storage, onError }: CountDeps): Count => (series: CounterSeriesName, options?: IncrementOptions): void => {
  try {
    if (!isEnabled()) {
      return;
    }
    storage().increment(series, options).catch((error: unknown) => onError(error, series));
  } catch (error) {
    onError(error, series);
  }
};
