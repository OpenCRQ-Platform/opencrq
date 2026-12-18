import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';

type RouterOutputs = inferRouterOutputs<TRPCRouter>;
export type AttackFindingReading = NonNullable<RouterOutputs['controlValidation']['getAttackFindingReading']>;
export type AttackTest = AttackFindingReading['attacks'][number];
export type AttackControl = AttackFindingReading['controls'][number];

/**
 * The control the finding's result counts against: the first its family implements that covers the
 * technique for the attack's function, none when no such control exists, whatever the family maps to.
 */
export const countedControlOf = <Control extends AttackControl>(controls: ReadonlyArray<Control>): Control | null =>
  controls.find((control) => control.effect !== 'not_covered') ?? null;

/** The finding's own result, none when its scenarios disagree: one alone would contradict its state. */
export const ownResultOf = (reading: AttackFindingReading): { result: AttackTest['result'] } | null =>
  (reading.resultsDisagree ? null : { result: reading.attacks.find((attack) => attack.current)?.result ?? null });
