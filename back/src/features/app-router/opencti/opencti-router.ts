import type { DrizzleDB } from '@app/module';
import { OPENCTI_THREAT_VISIBILITIES, openctiConnectorSettings, openctiStreamState } from '@app/module';
import { TRPCError } from '@trpc/server';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { TenantProcedure } from '../app-router-router';
import type { DescribedStream } from './opencti-stream-filter-utils';
import { isOriginAuthorizedForItsTenant } from '../tenant-access-utils';
import { config } from '../../../config';
import { router } from '../../../trpc';
import { createLogger } from '../../../utils/logger';
import { assertOneServiceAccountChoice, NewServiceAccountSchema } from '../integrations/new-service-account-input';
import { userSessionOnly } from '../user-session-only';
import { probeReaderLink, READER_LINKS, readerAuthorization } from '../xtm/xtm-router';
import { computeTimelineProgressPercent } from './opencti-backfill-progress-utils';
import { describeStreams, STREAM_RELATIONSHIPS, STREAM_VERDICTS, streamFilterGroupSchema } from './opencti-stream-filter-utils';

const { logWarn } = createLogger({ feature: 'opencti' });

const OpenctiConnectorSettingsSchema = createSelectSchema(openctiConnectorSettings)
  .extend(createSelectSchema(openctiStreamState).omit({ tenantId: true }).shape);

const STREAM_COLLECTIONS_QUERY = `
  query StreamCollections {
    streamCollections {
      edges {
        node { id name description filters origin_filters stream_live }
      }
    }
  }
`;

const streamCollectionsResponseSchema = z.object({
  data: z.object({
    streamCollections: z.object({
      edges: z.array(z.object({
        node: z.object({
          id: z.string(),
          name: z.string(),
          description: z.string().nullable().optional(),
          filters: z.string().nullable().optional(),
          origin_filters: z.string().nullable().optional(),
          stream_live: z.boolean().nullable().optional(),
        }),
      })),
    }),
  }),
});

/**
 * Lists the OpenCTI Live Streams the deployment's token can see, via the GraphQL API: used to
 * populate the stream picker in the Configure form. Separate from the SSE consumption path
 * (`opencti-sse-client.ts`), which only ever connects to one already-chosen stream.
 */
export const fetchOpenCtiStreams = async (url: string, token: string, signal?: AbortSignal): Promise<Array<DescribedStream>> => {
  const res = await fetch(`${url.replace(/\/$/, '')}/graphql`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: STREAM_COLLECTIONS_QUERY }),
    signal,
  });
  if (res.status === 401 || res.status === 403) {
    throw new TRPCError({ code: 'UNAUTHORIZED', message: `OpenCTI GraphQL auth error (${res.status})` });
  }
  const body = await res.text();
  if (res.status === 429) {
    // The HTTP hook traces every 4xx as the caller's refusal; this one is OpenCTI's own state.
    logWarn('OpenCTI GraphQL rate-limited the stream listing', { status: res.status });
    throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: `OpenCTI GraphQL rate-limited the request (${res.status})` });
  }
  if (res.status >= 500) {
    throw new TRPCError({ code: 'BAD_GATEWAY', message: `OpenCTI GraphQL error: ${res.status} — ${body.slice(0, 300)}` });
  }
  if (!res.ok) {
    // Anything else 4xx (malformed URL, unknown route, etc.) is a deployment config issue, not OpenCTI's own server failing.
    throw new TRPCError({ code: 'BAD_REQUEST', message: `OpenCTI GraphQL error: ${res.status} — ${body.slice(0, 300)}` });
  }
  let json;
  try {
    json = JSON.parse(body);
  } catch {
    // Not `PARSE_ERROR` (that code means the tRPC request itself was malformed, mapped to HTTP 400): this is OpenCTI's response failing to parse, still a `BAD_GATEWAY`.
    throw new TRPCError({ code: 'BAD_GATEWAY', message: `OpenCTI GraphQL returned non-JSON response: ${body.slice(0, 300)}` });
  }
  const parsed = streamCollectionsResponseSchema.safeParse(json);
  if (!parsed.success) {
    throw new TRPCError({ code: 'BAD_GATEWAY', message: `OpenCTI GraphQL returned an unexpected response shape: ${body.slice(0, 300)}` });
  }
  return describeStreams(parsed.data.data.streamCollections.edges.map(({ node }) => node));
};

export const openctiRouter = (procedure: TenantProcedure, db: DrizzleDB) => router({
  getSettings: procedure
    .output(OpenctiConnectorSettingsSchema.nullable())
    .query(async ({ ctx: { services, origin } }) => {
      if (!origin.tenantId) {
        throw new TRPCError({ code: 'UNAUTHORIZED' });
      }
      return services.withOrigin(origin).openctiConnector.getSettings(origin.tenantId);
    }),

  // bounded-by: the Live Streams an OpenCTI admin configured, read from that instance's API
  listStreams: procedure
    .output(z.array(z.object({
      id: z.string(),
      name: z.string(),
      description: z.string().nullable(),
      rawFilter: z.string().nullable(),
      filterGroup: streamFilterGroupSchema.nullable(),
      verdict: z.enum(STREAM_VERDICTS),
      missingRelationships: z.array(z.enum(STREAM_RELATIONSHIPS)),
      replaysHistory: z.boolean(),
    })))
    .query(async ({ ctx: { services, origin } }) => {
      if (!origin.tenantId) {
        throw new TRPCError({ code: 'UNAUTHORIZED' });
      }
      // A client's tenantId is unchecked `x-tenant-id`, unlike a connector's, already bound to its
      // own service account's tenant — without this, a client could read another tenant's live
      // OpenCTI token and use it to list that tenant's streams.
      if (!(await isOriginAuthorizedForItsTenant(origin, (t) => services.withOrigin(origin).tenants.callerReachesTenant(t)))) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }
      // The deployment's token lists every stream, whatever markings the reader holds: only a person
      // who configures the connector may see them.
      if (!(await services.withOrigin(origin).capabilities.hasManageSecurity())) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }
      const openctiConfig = config().connectors?.opencti?.[origin.tenantId];
      if (!openctiConfig) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'OpenCTI is not configured for this tenant.' });
      }
      try {
        return await fetchOpenCtiStreams(openctiConfig.url, openctiConfig.token);
      } catch (err) {
        // Same token authenticates both this listing call and the Live Stream SSE connection:
        // if it's rejected here, the tenant's own connector (if enabled) is equally dead and would
        // otherwise keep retrying forever with no visible signal on the Settings page.
        if (err instanceof TRPCError && err.code === 'UNAUTHORIZED' && origin.tenantId) {
          const settings = await services.withOrigin(origin).openctiConnector.getSettings(origin.tenantId);
          if (settings?.enabled) {
            await services.withOrigin(origin).openctiConnector.markAuthFailed(origin.tenantId);
          }
        }
        throw err;
      }
    }),

  configure: procedure
    .input(z.object({
      // One of the two: an existing account, or one created in the same transaction as the binding.
      serviceAccountId: z.uuid().optional(),
      newServiceAccount: NewServiceAccountSchema.optional(),
      streamId: z.string().min(1),
    }))
    .output(z.object({ serviceAccountId: z.string() }))
    .mutation(async ({ input, ctx: { services, origin } }) => {
      assertOneServiceAccountChoice(input);
      if (!origin.tenantId) {
        throw new TRPCError({ code: 'UNAUTHORIZED' });
      }
      const canManage = await services.withOrigin(origin).capabilities.hasManageSecurity();
      if (!canManage) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }
      const scoped = services.withOrigin(origin);
      if (input.newServiceAccount !== undefined) {
        const serviceAccountId = await scoped.openctiConnector.configureWithNewServiceAccount(
          origin.tenantId,
          input.newServiceAccount.name,
          input.streamId,
        );
        return { serviceAccountId };
      }
      const { serviceAccountId } = input;
      if (serviceAccountId === undefined) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'A service account is required' });
      }
      const serviceAccount = await scoped.serviceAccounts.getServiceAccount(serviceAccountId);
      if (!serviceAccount) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Service account not found' });
      }
      await scoped.openctiConnector.configure(origin.tenantId, serviceAccountId, input.streamId);
      return { serviceAccountId };
    }),

  getReaderLink: procedure
    // XTM One's registrations decide it, which no table write here moves.
    .meta({ reads: [] })
    .output(z.object({ link: z.enum(READER_LINKS) }))
    .query(async ({ ctx: { services, origin, user } }) => {
      if (!origin.tenantId) {
        throw new TRPCError({ code: 'UNAUTHORIZED' });
      }
      if (!(await isOriginAuthorizedForItsTenant(origin, (t) => services.withOrigin(origin).tenants.callerReachesTenant(t)))) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }
      const connection = config().connectors?.opencti?.[origin.tenantId];
      return { link: connection ? await probeReaderLink(readerAuthorization(db, user), connection) : 'unknown' };
    }),

  getThreatVisibility: procedure
    .output(z.object({ threatVisibility: z.enum(OPENCTI_THREAT_VISIBILITIES) }))
    .query(async ({ ctx: { services, origin } }) => {
      if (!origin.tenantId) {
        throw new TRPCError({ code: 'UNAUTHORIZED' });
      }
      return { threatVisibility: await services.withOrigin(origin).openctiConnector.getThreatVisibility(origin.tenantId) };
    }),

  setThreatVisibility: procedure
    .use(userSessionOnly)
    .input(z.object({ threatVisibility: z.enum(OPENCTI_THREAT_VISIBILITIES) }))
    .mutation(async ({ input, ctx: { services, origin } }) => {
      const scoped = services.withOrigin(origin);
      if (!await scoped.capabilities.hasManageSecurity()) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }
      await scoped.openctiConnector.setThreatVisibility(input.threatVisibility);
    }),

  setEnabled: procedure
    .input(z.object({ enabled: z.boolean() }))
    .mutation(async ({ input, ctx: { services, origin } }) => {
      if (!origin.tenantId) {
        throw new TRPCError({ code: 'UNAUTHORIZED' });
      }
      const canManage = await services.withOrigin(origin).capabilities.hasManageSecurity();
      if (!canManage) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }
      await services.withOrigin(origin).openctiConnector.setEnabled(origin.tenantId, input.enabled);
    }),

  getBackfillProgress: procedure
    .output(z.discriminatedUnion('isCatchingUp', [
      z.object({ isCatchingUp: z.literal(true), mirroredObjectCount: z.number(), progressPercent: z.number().nullable() }),
      z.object({ isCatchingUp: z.literal(false), progressPercent: z.number().nullable() }),
    ]))
    .query(async ({ ctx: { services, origin } }) => {
      if (!origin.tenantId) {
        throw new TRPCError({ code: 'UNAUTHORIZED' });
      }
      const connector = services.withOrigin(origin).openctiConnector;
      const settings = await connector.getSettings(origin.tenantId);
      // `reachedLiveTailAt` is a permanent latch (see `opencti-connector-manager.ts`): once set, a
      // later quiet live period can never make this look like we're catching up again.
      const isCatchingUp = !!settings?.enabled && !settings.reachedLiveTailAt;
      const progressPercent = computeTimelineProgressPercent({
        historyStartAt: settings?.historyStartAt ?? null,
        backfillTargetAt: settings?.backfillTargetAt ?? null,
        currentEventAt: settings?.lastEventAt ?? null,
        reachedLiveTailAt: settings?.reachedLiveTailAt ?? null,
      });
      return isCatchingUp
        ? { isCatchingUp, mirroredObjectCount: await connector.countStreamObjects(), progressPercent }
        : { isCatchingUp, progressPercent };
    }),
});
