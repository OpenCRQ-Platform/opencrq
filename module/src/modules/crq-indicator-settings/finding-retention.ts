/** A tenant that never set the delay has its findings purged after this many days. */
export const FINDING_RETENTION_DEFAULT_DAYS = 400;

/** Ten years: a longer delay would carry the purge's date outside what a timestamp holds. */
export const FINDING_RETENTION_MAX_DAYS = 3650;

/** The longest look-back of the screens that read findings no source observes any more. */
const SCREEN_LOOK_BACK_DAYS = 367;

/** Whether a delay purges findings a screen still shows. */
export const isRetentionShorterThanScreens = (days: number): boolean => days < SCREEN_LOOK_BACK_DAYS;
