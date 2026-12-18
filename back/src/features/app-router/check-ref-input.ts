import type { CheckRef, MisconfigurationCheck, MisconfigurationKind } from '@app/module';
import { MISCONFIGURATION_CHECK_VALUES, MISCONFIGURATION_DETAIL_MAX_LENGTH, MISCONFIGURATION_KIND_VALUES } from '@app/module';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';

/**
 * The fields naming one misconfiguration or one compliance check: a misconfiguration by its check, kind
 * and wording, a check by its folded name. Optional each, so a procedure can extend them; `checkRefOf`
 * refuses an input naming neither.
 */
export const CHECK_REF_FIELDS = {
  check: z.enum(MISCONFIGURATION_CHECK_VALUES).optional(),
  kind: z.enum(MISCONFIGURATION_KIND_VALUES).optional(),
  detail: z.string().min(1).max(MISCONFIGURATION_DETAIL_MAX_LENGTH).nullable().default(null),
  checkName: z.string().min(1).max(MISCONFIGURATION_DETAIL_MAX_LENGTH).optional(),
};

export const checkRefOf = (input: { check?: MisconfigurationCheck, kind?: MisconfigurationKind, detail: string | null, checkName?: string }): CheckRef => {
  if (input.checkName !== undefined) {
    return { checkName: input.checkName };
  }
  if (input.check !== undefined && input.kind !== undefined) {
    return { check: input.check, kind: input.kind, detail: input.detail };
  }
  throw new TRPCError({ code: 'BAD_REQUEST', message: 'Name a check by its name, or a misconfiguration by its check and kind' });
};
