/**
 * The tables only the findings writer may write, by their Drizzle export name, which
 * `app/no-finding-table-write` reads: a finding definition, a finding and an observation. Their SQL
 * names are the snake case of these.
 */
export const findingTables = [
  'assetEvidence',
  'assetEvidenceSources',
  'findingDefinitions',
];
