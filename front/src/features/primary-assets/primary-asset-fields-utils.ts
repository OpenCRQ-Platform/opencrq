import type { SecurityNeedCriterion, SecurityNeedLevel } from '@app/module/client';
import { SECURITY_NEED_CRITERIA, SECURITY_NEED_LEVELS } from '@app/module/client';
import { compareText, foldText } from '@app/utils/text-fold';

export const DURATION_UNITS = ['minutes', 'hours', 'days'] as const;
export type DurationUnit = (typeof DURATION_UNITS)[number];

const UNIT_MINUTES: Record<DurationUnit, number> = { minutes: 1, hours: 60, days: 24 * 60 };

export interface DurationParts {
  amount: number | null,
  unit: DurationUnit,
}

/** 0 for an unset level, so an unset one sorts below `not_applicable`. */
export const securityNeedRank = (level: SecurityNeedLevel | null): number =>
  (level === null ? 0 : SECURITY_NEED_LEVELS.indexOf(level) + 1);

/** The highest of the levels set, the FIPS 199 high-water mark, `null` when none is. */
export const overallSecurityNeed = (needs: Record<SecurityNeedCriterion, SecurityNeedLevel | null>): SecurityNeedLevel | null =>
  SECURITY_NEED_CRITERIA.reduce<SecurityNeedLevel | null>(
    (highest, criterion) => (securityNeedRank(needs[criterion]) > securityNeedRank(highest) ? needs[criterion] : highest),
    null,
  );

/** The largest unit the minutes divide into evenly: only minutes are stored, so 24 hours reopens as 1 day. */
export const splitDuration = (minutes: number | null): DurationParts => {
  if (minutes === null) {
    return { amount: null, unit: 'hours' };
  }
  const unit = minutes > 0 && minutes % UNIT_MINUTES.days === 0
    ? 'days'
    : minutes > 0 && minutes % UNIT_MINUTES.hours === 0 ? 'hours' : 'minutes';
  return { amount: minutes / UNIT_MINUTES[unit], unit };
};

export const durationMinutes = ({ amount, unit }: DurationParts): number | null =>
  (amount === null ? null : Math.round(amount * UNIT_MINUTES[unit]));

/** ISO/TS 22317 keeps the RTO within the MTPD; a breach is worth a warning, never a refusal. */
export const isRtoAboveMtpd = (rtoMinutes: number | null, mtpdMinutes: number | null): boolean =>
  rtoMinutes !== null && mtpdMinutes !== null && rtoMinutes > mtpdMinutes;

/** The business functions already used, once each whatever their case or accents, in reading order. */
export const businessFunctionSuggestions = (rows: ReadonlyArray<{ businessFunction: string | null }>): Array<string> => {
  const byFolded = new Map<string, string>();
  for (const { businessFunction } of rows) {
    const trimmed = businessFunction?.trim();
    if (trimmed && !byFolded.has(foldText(trimmed))) {
      byFolded.set(foldText(trimmed), trimmed);
    }
  }
  return [...byFolded.values()].sort(compareText);
};

/** The option standing for the assets with no business function, a value no function takes. */
export const NO_BUSINESS_FUNCTION = '__no_business_function__';

/** What a filter compares a business function by: case, accents and spaces ignored. */
export const businessFunctionKey = (value: string): string => (value === NO_BUSINESS_FUNCTION ? value : foldText(value.trim()));

/** The suggestions, then the option for the assets with none when one has none. */
export const businessFunctionOptions = (rows: ReadonlyArray<{ businessFunction: string | null }>): Array<string> => [
  ...businessFunctionSuggestions(rows),
  ...(rows.some((row) => !row.businessFunction?.trim()) ? [NO_BUSINESS_FUNCTION] : []),
];

/** Compared as the server stores it: trimmed, case kept. */
export const isReferenceTaken = (
  rows: ReadonlyArray<{ id: string, reference: string | null }>,
  reference: string | null,
  ownId: string | null,
): boolean => {
  const trimmed = reference?.trim();
  return !!trimmed && rows.some((row) => row.id !== ownId && row.reference === trimmed);
};

export type OverallLevelId = 'not_set' | SecurityNeedLevel;

/** From the highest level, the unset ones last. */
export const OVERALL_LEVEL_IDS: ReadonlyArray<OverallLevelId> = [...[...SECURITY_NEED_LEVELS].reverse(), 'not_set'];

type NativeFieldsRow = Record<SecurityNeedCriterion, SecurityNeedLevel | null> & { businessFunction: string | null };

const businessFunctionKeyOf = (row: NativeFieldsRow): string => businessFunctionKey(row.businessFunction?.trim() || NO_BUSINESS_FUNCTION);

const levelIdOf = (row: NativeFieldsRow): OverallLevelId => overallSecurityNeed(row) ?? 'not_set';

/** Drops the rows whose business function or overall level is hidden. */
export const filterByNativeFields = <T extends NativeFieldsRow>(
  rows: ReadonlyArray<T>,
  { hiddenFunctions, hiddenLevels }: { hiddenFunctions: ReadonlyArray<string>, hiddenLevels: ReadonlyArray<OverallLevelId> },
): Array<T> => {
  const hiddenKeys = new Set(hiddenFunctions.map(businessFunctionKey));
  return rows.filter((row) => !hiddenKeys.has(businessFunctionKeyOf(row)) && !hiddenLevels.includes(levelIdOf(row)));
};

/** How many rows each business function (by `businessFunctionKey`) and each overall level holds. */
export const nativeFieldCounts = (rows: ReadonlyArray<NativeFieldsRow>): { functions: Map<string, number>, levels: Map<OverallLevelId, number> } => {
  const functions = new Map<string, number>();
  const levels = new Map<OverallLevelId, number>();
  for (const row of rows) {
    const functionKey = businessFunctionKeyOf(row);
    const level = levelIdOf(row);
    functions.set(functionKey, (functions.get(functionKey) ?? 0) + 1);
    levels.set(level, (levels.get(level) ?? 0) + 1);
  }
  return { functions, levels };
};
