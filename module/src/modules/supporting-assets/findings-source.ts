import type { ObservationMessage } from './observation-message';

/**
 * A source of findings: what it read, turned into observation messages. It is handed no database,
 * so what it reports is written by the service that applies messages and by nothing else.
 */
export type FindingsSource<Read> = (read: Read) => ReadonlyArray<ObservationMessage>;
