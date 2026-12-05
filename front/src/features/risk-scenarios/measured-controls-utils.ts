/** The name of a catalogue rung, the part of its label before the description. */
export const rungTitle = (label: string): string => label.split(':')[0].trim();

/** A share in [0, 1] as a whole percent, rounded half up. */
export const coveragePercent = (coverage: number): number => Math.round(coverage * 100);
