/** A figure that counts rows opens their list only when it counts one: a count of none has nothing to open. */
export const isOpenableCount = (count: number): boolean => count > 0;

/** A fraction as a whole percent, or null when it is unknown: a stat with no figure is left out, never drawn empty. */
export const percentFigure = (fraction: number | null, locale: string): string | null =>
  fraction === null ? null : new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(fraction);
