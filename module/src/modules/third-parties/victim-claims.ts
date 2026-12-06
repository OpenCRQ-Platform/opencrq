export interface VictimClaimDates {
  startTime: string | null,
  created: string | null,
}

export interface VictimClaimSummary {
  count: number,
  firstAt: Date | null,
  lastAt: Date | null,
}

const parsed = (value: string | null): Date | null => {
  if (value === null) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

/** When the targeting began as the source states it, else when the claim was written; null when neither parses. */
export const victimClaimDate = (claim: VictimClaimDates): Date | null => parsed(claim.startTime) ?? parsed(claim.created);

/** A claim without a date counts, and moves neither bound. */
export const summarizeVictimClaims = (claims: ReadonlyArray<VictimClaimDates>): VictimClaimSummary => {
  const times = claims.map(victimClaimDate).filter((date): date is Date => date !== null).map((date) => date.getTime());
  return {
    count: claims.length,
    firstAt: times.length === 0 ? null : new Date(Math.min(...times)),
    lastAt: times.length === 0 ? null : new Date(Math.max(...times)),
  };
};
