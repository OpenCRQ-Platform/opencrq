import type { AnnualLossDistribution } from './engine/annual-loss';

/** The columns a stored annual loss distribution is made of. */
export const annualLossColumns = (distribution: AnnualLossDistribution) => ({
  years: distribution.years,
  mean: distribution.mean,
  lossYearShare: distribution.lossYearShare,
  lossEventYearShare: distribution.lossEventYearShare,
  probabilities: distribution.quantiles.map((quantile) => quantile.probability),
  losses: distribution.quantiles.map((quantile) => quantile.loss),
});
