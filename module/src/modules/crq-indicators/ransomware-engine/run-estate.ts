import type { DeclaredEstateRow } from '../../declared-estate/service';
import type { RansomwareEngineInputs } from './types';

/** The assets a declared estate stands for: the middle of each declared range, since the run draws between its bounds. */
export const declaredAssetCount = (estate: ReadonlyArray<DeclaredEstateRow>): number =>
  estate.reduce((sum, row) => sum + Math.round((row.low + row.high) / 2), 0);

/**
 * The techniques the engine can play for this scenario, and the ones some control can prevent: the
 * same two figures the attack run engine stores, over the initial access and chain techniques the
 * engine reads.
 */
export const techniqueCoverage = (inputs: RansomwareEngineInputs): { techniqueCount: number, coveredTechniqueCount: number } => {
  const played = new Set<string>([
    ...Object.entries(inputs.techniqueUses).filter(([, uses]) => uses > 0).map(([technique]) => technique),
    ...Object.values(inputs.stepTechniques).flatMap((step) => step.map((technique) => technique.techniqueId)),
  ]);
  const prevented = new Set(inputs.controls.flatMap((control) => control.prevents));
  return { techniqueCount: played.size, coveredTechniqueCount: [...played].filter((technique) => prevented.has(technique)).length };
};
