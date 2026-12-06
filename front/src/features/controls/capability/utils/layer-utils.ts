import type { CoverageBucket, StrengthRung } from '@app/module/client';
import { COVERAGE_BUCKETS } from '@app/module/client';

interface DeclaredPosture {
  strengthRung: StrengthRung,
  coverageBucket: CoverageBucket,
}

/**
 * Why a layer's declaration cannot hold as it stands: it is a part of its control, so it cannot be
 * present where the control is absent, nor cover more than the control does, and the engine counts
 * it within its control whatever it declares.
 */
export type LayerWarning = 'control-absent' | 'above-control-coverage';

const isPresent = (posture: DeclaredPosture | null): posture is DeclaredPosture =>
  posture !== null && posture.strengthRung !== 'L0' && posture.coverageBucket !== 'L0';

export const layerWarningOf = (layer: DeclaredPosture | null, control: DeclaredPosture | null): LayerWarning | null => {
  if (!isPresent(layer)) {
    return null;
  }
  if (!isPresent(control)) {
    return 'control-absent';
  }
  return COVERAGE_BUCKETS.indexOf(layer.coverageBucket) > COVERAGE_BUCKETS.indexOf(control.coverageBucket)
    ? 'above-control-coverage'
    : null;
};
