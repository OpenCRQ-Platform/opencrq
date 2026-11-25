import { DECLARED_CRITICALITY_VALUES, SECURITY_CRITERIA, SECURITY_NEED_LEVELS, SUPPORT_TO_PRIMARY_LINK_ROLES } from '@app/module';
import { z } from 'zod';

export const DERIVED_CRITERION_ORIGIN_SCHEMA = z.object({
  primaryAssetId: z.uuid(),
  primaryAssetName: z.string(),
  roles: z.array(z.enum(SUPPORT_TO_PRIMARY_LINK_ROLES)),
});

/** A supporting asset's criticality derived from the needs of the primary assets its direct links serve. */
export const DERIVED_CRITICALITY_SCHEMA = z.object({
  level: z.enum(DECLARED_CRITICALITY_VALUES).nullable(),
  criterion: z.enum(SECURITY_CRITERIA).nullable(),
  criteria: z.array(z.object({
    criterion: z.enum(SECURITY_CRITERIA),
    level: z.enum(SECURITY_NEED_LEVELS),
    origins: z.array(DERIVED_CRITERION_ORIGIN_SCHEMA),
  })),
});

/** Where the criticality a finding is scored with comes from: a derived level, or the declared value's own origin. */
export const CRITICALITY_ORIGIN_SCHEMA = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('derived'),
    criterion: z.enum(SECURITY_CRITERIA),
    level: z.enum(SECURITY_NEED_LEVELS),
    origins: z.array(DERIVED_CRITERION_ORIGIN_SCHEMA),
  }),
  z.object({ kind: z.literal('manual') }),
  z.object({ kind: z.literal('connector'), sources: z.array(z.string()) }),
  z.object({
    kind: z.literal('identity'),
    identity: z.object({ id: z.uuid(), name: z.string().nullable(), derivedName: z.string().nullable() }).nullable(),
  }),
  z.object({ kind: z.literal('unknown') }),
]);
