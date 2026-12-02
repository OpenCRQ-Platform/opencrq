import { TRPCError } from '@trpc/server';
import { isTelemetryPage, PAGE_BATCH_MAX_PAGES } from '@app/utils';
import { z } from 'zod';
import type { UsageTelemetryStatus } from '../../../services/usage-telemetry/usage-status';
import type { ProtectedProcedure } from '../../../trpc';
import type { ActivityHooks } from '../../../services/usage-telemetry';
import { router, XTM_ONE_SESSION_ID } from '../../../trpc';
import { USAGE_TELEMETRY_STATES } from '../../../services/usage-telemetry/usage-status';
import { boundedPageOpens } from './page-opens';

const NOT_SENT_YET: UsageTelemetryStatus = { state: 'not_sent_yet', lastSuccessAt: null };

const StatusSchema = z.object({
  state: z.enum(USAGE_TELEMETRY_STATES),
  lastSuccessAt: z.string().nullable(),
});

const PageOpensSchema = z.object({
  pages: z.array(z.object({
    page: z.string().refine(isTelemetryPage, 'Not a page of the application'),
    count: z.number().int().min(1),
  })).max(PAGE_BATCH_MAX_PAGES),
});

/**
 * Open to a signed-in user of any tenant or none. A service account token has no session, so the
 * base procedure refuses it; an XTM One token carries a synthetic one, refused here: neither is a
 * person opening a page.
 */
export const usageTelemetryRouter = (
  procedure: ProtectedProcedure,
  telemetry: ActivityHooks = {},
  readUsageTelemetryStatus?: () => Promise<UsageTelemetryStatus>,
) => router({
  getStatus: procedure
    .output(StatusSchema)
    .query(async (): Promise<UsageTelemetryStatus> => await readUsageTelemetryStatus?.() ?? NOT_SENT_YET),
  recordPageOpens: procedure
    .input(PageOpensSchema)
    .mutation(({ input, ctx: { session } }) => {
      if (session.id === XTM_ONE_SESSION_ID) {
        throw new TRPCError({ code: 'FORBIDDEN', message: 'Page counts come from a user session, an XTM One token cannot post them' });
      }
      telemetry.onPagesOpened?.(boundedPageOpens(input.pages));
    }),
});
