import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';

type RouterOutputs = inferRouterOutputs<TRPCRouter>;
export type UniqueMisconfigurationFinding = NonNullable<RouterOutputs['findingScore']['getUniqueMisconfigurationFinding']>;
export type MisconfigurationFixLeverRow = RouterOutputs['crqIndicators']['getMisconfigurationFixLevers'][number];
export type UniqueMisconfigurationAsset = RouterOutputs['findingScore']['listUniqueMisconfigurationAssets']['items'][number];
export type UniqueMisconfigurationEvent = RouterOutputs['findingScore']['listUniqueMisconfigurationEvents']['items'][number];
export type MonthlyTests = RouterOutputs['findingScore']['getUniqueMisconfigurationMonthlyTests'][number];

export interface CheckScenario {
  id: string,
  name: string,
  organizationId: string,
  aleMean: number | null,
}

/** The risk scenarios whose data the check's assets carry, once each: the levers list a scenario once per owner of a fix. */
export const scenariosOfLevers = (rows: ReadonlyArray<Pick<MisconfigurationFixLeverRow, 'id' | 'name' | 'organizationId' | 'aleMean'>>): Array<CheckScenario> => {
  const byId = new Map<string, CheckScenario>();
  for (const { id, name, organizationId, aleMean } of rows) {
    if (!byId.has(id)) {
      byId.set(id, { id, name, organizationId, aleMean });
    }
  }
  return [...byId.values()];
};

const monthKeyOf = (date: Date): string => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

export const MONTHLY_TESTS_MONTHS = 12;

/** The twelve months ending with the reader's current one, oldest first, a month no run tested at zero. */
export const monthlyTestSeries = (rows: ReadonlyArray<MonthlyTests>, now: Date): Array<MonthlyTests> => {
  const byMonth = new Map(rows.map((row) => [row.month, row]));
  return Array.from({ length: MONTHLY_TESTS_MONTHS }, (_, index) => {
    const month = monthKeyOf(new Date(now.getFullYear(), now.getMonth() - (MONTHLY_TESTS_MONTHS - 1 - index), 1));
    return byMonth.get(month) ?? { month, failed: 0, passed: 0 };
  });
};
