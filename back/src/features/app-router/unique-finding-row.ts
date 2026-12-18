import { EXPECTATION_TYPE_VALUES, FINDING_DEFINITION_KIND_VALUES, MISCONFIGURATION_CHECK_VALUES, MISCONFIGURATION_KIND_VALUES, SEVERITY_BANDS } from '@app/module';
import { z } from 'zod';

export const UniqueFindingRowSchema = z.object({
  key: z.string(),
  type: z.enum(FINDING_DEFINITION_KIND_VALUES),
  cveId: z.string().nullable(),
  cveTitle: z.string().nullable(),
  knownExploited: z.boolean().nullable(),
  epss: z.number().nullable(),
  mitreTechniqueExternalId: z.string().nullable(),
  mitreTechniqueName: z.string().nullable(),
  expectationType: z.enum(EXPECTATION_TYPE_VALUES).nullable(),
  misconfigurationCheck: z.enum(MISCONFIGURATION_CHECK_VALUES).nullable(),
  misconfigurationKind: z.enum(MISCONFIGURATION_KIND_VALUES).nullable(),
  misconfigurationDetail: z.string().nullable(),
  /** A compliance check's folded name, which its unique finding is addressed by, and its name as its definition reads it. */
  checkName: z.string().nullable(),
  checkTitle: z.string().nullable(),
  score: z.number().int().nullable(),
  band: z.enum(SEVERITY_BANDS).nullable(),
  worstScore: z.number().int().nullable(),
  worstBand: z.enum(SEVERITY_BANDS).nullable(),
  pendingVector: z.boolean(),
  nvdRecordMissing: z.boolean(),
  affectedAssetCount: z.number().int(),
  sources: z.array(z.string()),
  firstSeenAt: z.date(),
});
