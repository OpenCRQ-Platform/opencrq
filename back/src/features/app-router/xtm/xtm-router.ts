import type { DrizzleDB, OpenctiThreatVisibility } from '@app/module';
import { OPENCTI_THREAT_VISIBILITIES, withoutReaderScope } from '@app/module';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import type { AuthUser } from '../../../trpc';
import type { TenantProcedure } from '../app-router-router';
import type { CounterpartProvider } from './xtm-counterpart-utils';
import type { ProductConnection, ReaderAuthorization, XtmOneReaderHeaders } from './xtm-providers';
import { isOriginAuthorizedForItsTenant } from '../tenant-access-utils';
import { config } from '../../../config';
import { router } from '../../../trpc';
import { authenticateXtmOneJwt } from '../../xtm-one/xtm-one-auth';
import { getXtmOneSettings } from '../../xtm-one/xtm-one-config';
import { buildXtmOneHeaders } from '../../xtm-one/xtm-one-headers';
import { readerTokenExchange } from '../../xtm-one/xtm-one-token-exchange';
import { COUNTERPART_KINDS, COUNTERPART_PRODUCTS, MAX_COUNTERPART_KEYS, resolveCounterparts, xtmConnections } from './xtm-counterpart-utils';
import { counterpartAccess, readCounterpartIssues } from './counterpart-access';
import { probeReaderIssue, READER_ACCESS_ISSUES, THREAT_ACCESS_ISSUES } from './reader-access-issue';
import { openctiPublicUrl } from './opencti-public-url';
import { publicProductUrls } from './public-product-urls';
import { lookupXtmObjects,resolveLookupFactsOrigin, XTM_LOOKUP_KINDS, XTM_USER_TOKEN_HEADER } from './xtm-lookup';
import { openaevProvider, openctiProvider, xtmOneProvider } from './xtm-providers';
import { readXtmOneFindingLinks } from './xtm-one-finding';

/** An authorization with no reader identity to sign, and why: a lookup made with it reaches nothing. */
const signsNothing = (unsigned: string): ReaderAuthorization => Object.assign(() => Promise.resolve(null), { unsigned });
const NO_READER = signsNothing('no user to sign for');
const NO_XTM_ONE = signsNothing('XTM One is not configured');

/**
 * The bearer a sibling product reads with on behalf of one OpenCRQ user: a short-lived JWT XTM One
 * signs for that user, addressed to the product (`readerTokenExchange`), which the product verifies
 * against XTM One's `GET /xtm/auth/jwks` and resolves to its own user by email. `null` without a user
 * (a service account or a connector never pivots) or without XTM One.
 *
 * XTM One addresses a token only to the URL a product registered: OpenCTI's is the one its settings
 * name (`openctiPublicUrl`); OpenAEV's is taken to be the connector URL.
 */
export const readerAuthorization = (db: DrizzleDB, user: AuthUser | null | undefined): ReaderAuthorization => {
  const settings = getXtmOneSettings();
  if (!user) {
    return NO_READER;
  }
  if (!settings) {
    return NO_XTM_ONE;
  }
  const identity = { id: user.id, email: user.email, name: user.name };
  return async (product, connection) => {
    const audience = product === 'opencti' ? await openctiPublicUrl.resolve(connection) : connection.url;
    return readerTokenExchange.exchange(settings, () => buildXtmOneHeaders(settings, db, identity), user.id, audience);
  };
};

/**
 * The bearer OpenCTI is asked a member's scope with: the member's own (`readerAuthorization`), or
 * the connector token once the tenant chose `service_account`, so every member reads what the
 * connector reads.
 */
export const readerScopeAuthorization = (
  db: DrizzleDB,
  user: AuthUser | null | undefined,
  threatVisibility: OpenctiThreatVisibility,
): ReaderAuthorization => {
  if (threatVisibility === 'service_account') {
    return (_product, connection) => Promise.resolve(connection.token);
  }
  return readerAuthorization(db, user);
};

export const READER_LINKS = ['linked', 'not_linked', 'unknown'] as const;

/**
 * Whether OpenCTI can be asked as one of this platform's members: `not_linked` only when XTM One
 * names OpenCTI's URL as no platform registered with it, so no member token can ever reach it;
 * `unknown` for any other failure, which says nothing about how OpenCTI is wired.
 */
export const probeReaderLink = async (
  authorization: ReaderAuthorization,
  connection: ProductConnection,
): Promise<typeof READER_LINKS[number]> => {
  const issue = await probeReaderIssue(authorization, 'opencti', connection);
  if (issue === null) {
    return 'linked';
  }
  return issue === 'not_linked' ? 'not_linked' : 'unknown';
};

/** No reader to sign for XTM One: its lookup reaches nothing. */
const NO_XTM_ONE_READER: XtmOneReaderHeaders = () => Promise.resolve(null);

/**
 * The headers one OpenCRQ user calls XTM One with (their short-lived JWT, as the chat proxy
 * sends); `null` without a user (a service account or a connector never pivots).
 */
export const xtmOneReaderHeaders = (db: DrizzleDB, user: AuthUser | null | undefined): XtmOneReaderHeaders => {
  const settings = getXtmOneSettings();
  if (!user || !settings) {
    return NO_XTM_ONE_READER;
  }
  return () => buildXtmOneHeaders(settings, db, { id: user.id, email: user.email, name: user.name });
};

/**
 * The providers of one tenant in the emblem order (XTM One, OpenCTI, OpenAEV), from the connections
 * its deployment already configures. Their lookups authenticate as the reader they sign for, never
 * with a connector token.
 */
export const tenantProviders = (
  tenantId: string,
  authorization: ReaderAuthorization = NO_READER,
  xtmOneHeaders: XtmOneReaderHeaders = NO_XTM_ONE_READER,
): Array<CounterpartProvider> => {
  const connectors = config().connectors;
  return [
    xtmOneProvider(getXtmOneSettings()?.url ?? null, xtmOneHeaders),
    openctiProvider(connectors?.opencti?.[tenantId], authorization, fetch, (connection) => publicProductUrls.resolve('opencti', connection)),
    openaevProvider(connectors?.openaev?.[tenantId], authorization),
  ];
};

const connectionSchema = z.object({
  product: z.enum(COUNTERPART_PRODUCTS),
  connected: z.boolean(),
  url: z.string().nullable(),
});

const counterpartSchema = z.object({
  key: z.string(),
  product: z.enum(COUNTERPART_PRODUCTS),
  objectId: z.string(),
  objectType: z.string(),
  objectName: z.string().nullable(),
  objectUrl: z.string(),
  facts: z.array(z.object({ key: z.string(), value: z.string() })),
});

const readerAccessIssueSchema = z.enum(READER_ACCESS_ISSUES).nullable();

const lookupObjectSchema = z.object({
  object_key: z.string(),
  object_id: z.string(),
  object_type: z.string(),
  object_name: z.string().nullable(),
  object_url: z.string(),
  object_facts: z.array(z.object({ key: z.string(), value: z.string() })),
});

/**
 * Cross-product awareness: which XTM products this tenant reaches, and which of their objects are
 * the same as ours. Never carries a credential; a client's `x-tenant-id` is checked against the
 * tenants it reaches before the tenant's connections are read.
 */
type TenantOrigin = Parameters<typeof isOriginAuthorizedForItsTenant>[0];

const authorizedTenant = async (origin: TenantOrigin, callerReachesTenant: (tenantId: string) => Promise<boolean>): Promise<string> => {
  if (!origin.tenantId) {
    throw new TRPCError({ code: 'UNAUTHORIZED' });
  }
  if (!(await isOriginAuthorizedForItsTenant(origin, callerReachesTenant))) {
    throw new TRPCError({ code: 'FORBIDDEN' });
  }
  return origin.tenantId;
};

export const xtmRouter = (procedure: TenantProcedure, db: DrizzleDB) => router({
  // bounded-by: COUNTERPART_PRODUCTS, one row per product this tenant can reach
  connections: procedure
    .output(z.array(connectionSchema))
    .query(async ({ ctx: { services, origin } }) => xtmConnections(tenantProviders(
      await authorizedTenant(origin, (t) => services.withOrigin(origin).tenants.callerReachesTenant(t)),
    ))),

  // bounded-by: MAX_COUNTERPART_KEYS keys per call, one lookup per connected product
  counterparts: procedure
    .input(z.object({
      kind: z.enum(COUNTERPART_KINDS),
      keys: z.array(z.string().max(512)).max(MAX_COUNTERPART_KEYS),
    }))
    .output(z.object({ counterparts: z.array(counterpartSchema), unavailable: z.array(z.enum(COUNTERPART_PRODUCTS)) }))
    .query(async ({ input, ctx: { services, origin, user } }) => {
      const tenantId = await authorizedTenant(origin, (t) => services.withOrigin(origin).tenants.callerReachesTenant(t));
      if (!user) {
        // Only a person pivots, with their own rights in the sibling product.
        return { counterparts: [], unavailable: [] };
      }
      return resolveCounterparts(tenantId, user.id, input.kind, input.keys, tenantProviders(tenantId, readerAuthorization(db, user), xtmOneReaderHeaders(db, user)));
    }),

  // Why the member's reads of OpenCTI and OpenAEV may fall short, `null` when nothing does: the
  // threats the reader scope narrows, and the counterparts, always read as the member.
  readerAccess: procedure
    // What the statements of the call do not read: XTM One's answers decide the category, and the
    // tenant's threat visibility is read by the tenant procedure.
    .meta({ reads: [] })
    .output(z.object({
      threats: z.enum(THREAT_ACCESS_ISSUES).nullable(),
      // Whose OpenCTI rights decide what the member reads: a screen words a hidden threat by it.
      threatVisibility: z.enum(OPENCTI_THREAT_VISIBILITIES),
      counterparts: z.object({ opencti: readerAccessIssueSchema, openaev: readerAccessIssueSchema }),
    }))
    .query(async ({ ctx: { services, origin, user, readerAccessIssue, threatVisibility } }) => {
      const tenantId = await authorizedTenant(origin, (t) => services.withOrigin(origin).tenants.callerReachesTenant(t));
      const counterparts = await readCounterpartIssues(counterpartAccess, {
        tenantId,
        userId: user?.id,
        connections: config().connectors,
        authorization: readerAuthorization(db, user),
      });
      // A category only when the tenant holds a threat this reader cannot read: a tenant with
      // nothing mirrored yet, or only unmarked threats, has nothing to be told.
      const hidesThreats = readerAccessIssue !== null
        && await services.withOrigin(withoutReaderScope(origin)).threatAnalyses.hasThreatHiddenFromUnresolvedReader();
      return { threats: hidesThreats ? readerAccessIssue : null, threatVisibility, counterparts };
    }),

  // bounded-by: one finding, one XTM One read of its cases
  // The XTM One counterpart of a finding XTM One pushed: its page and the cases it joined, read as the reader.
  findingLinks: procedure
    .input(z.object({ evidenceId: z.uuid() }))
    .output(z.object({
      findingUrl: z.string(),
      cases: z.array(z.object({ id: z.string(), title: z.string(), state: z.string(), url: z.string() })),
    }).nullable())
    .query(async ({ input, ctx: { services, origin, user } }) => {
      await authorizedTenant(origin, (t) => services.withOrigin(origin).tenants.callerReachesTenant(t));
      const finding = await services.withOrigin(origin).supportingAssets.getEvidenceDetail(input.evidenceId);
      if (!finding) {
        return null;
      }
      return readXtmOneFindingLinks(
        getXtmOneSettings()?.url ?? null,
        xtmOneReaderHeaders(db, user),
        finding.sources.map((source) => source.sourceFindingId),
      );
    }),

  // bounded-by: MAX_COUNTERPART_KEYS keys per call, one batched read of one kind
  // eslint-disable-next-line app/no-unused-router-endpoint -- OpenCTI and OpenAEV call it with a service-account token (and the XTM One user token), the UI does not
  lookup: procedure
    .input(z.object({
      kind: z.enum(XTM_LOOKUP_KINDS),
      keys: z.array(z.string().max(512)).max(MAX_COUNTERPART_KEYS),
    }))
    .output(z.array(lookupObjectSchema))
    .query(async ({ input, ctx: { services, origin, req } }) => {
      const tenantId = await authorizedTenant(origin, (t) => services.withOrigin(origin).tenants.callerReachesTenant(t));
      const baseUrl = getXtmOneSettings()?.platformUrl;
      if (!baseUrl) {
        return [];
      }
      const scoped = services.withOrigin(origin);
      // A person reads the facts with their own rights; a service account gets the link only
      // (opencrq #26), unless it forwards a token XTM One signed for a person of its tenant: then
      // the facts are read as that person (opencrq F4 part 2). Never logged: it is a credential.
      const tokenHeader = req.headers[XTM_USER_TOKEN_HEADER];
      const factsOrigin = await resolveLookupFactsOrigin(origin, Array.isArray(tokenHeader) ? tokenHeader[0] : tokenHeader, {
        authenticate: (token) => authenticateXtmOneJwt(db, token),
        reachesTenant: (userId, t) => services.withOrigin({ type: 'client', userId, tenantId: t }).tenants.callerReachesTenant(t),
      });
      const factsReader = factsOrigin ? services.withOrigin(factsOrigin) : null;
      return lookupXtmObjects({ kind: input.kind, keys: input.keys, baseUrl, tenantId, withFacts: factsReader !== null }, {
        threatsByStixIds: (stixIds) => scoped.threatAnalyses.getByStixIds(stixIds),
        cvesByCveIds: (cveIds) => scoped.cve.getCvesByCveIds(cveIds),
        assetsByHostnames: (hostnames) => scoped.supportingAssets.getByHostnames(hostnames),
        pushedFindings: (sourceFindingIds) => scoped.supportingAssets.getPushedFindings(sourceFindingIds),
        exposure: (kind, objectIds) => (factsReader ? factsReader.crqIndicators.getXtmExposure(kind, objectIds) : Promise.resolve(new Map())),
      });
    }),
});
