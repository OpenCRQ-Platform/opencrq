/**
 * `DataTable` still lives in the legacy library (`components/legacy-ui`) and stays there until the table migrates. This module is
 * the one place that names it, so a call site describing columns does not have to.
 */
export type { ColumnDefWithOptionsHeader } from '../legacy-ui';
