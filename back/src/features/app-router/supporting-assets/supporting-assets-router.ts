import {
  AI_TARGET_MODALITY_VALUES,
  AI_TARGET_PROVIDER_VALUES,
  ASSET_CATEGORY_VALUES,
  ASSET_CRITICALITY_VALUES,
  ASSET_IDENTITY_PROVIDER_VALUES,
  ASSET_MATCH_KEYS,
  ASSET_SORT_KEYS,
  ASSET_SUBCATEGORY_VALUES,
  CHECK_VERDICT_SOURCES,
  CHECK_VERDICTS,
  CLOUD_PROVIDER_VALUES,
  ConnectorBackedEvidenceError,
  CVE_AFFECTED_ASSET_SORT_KEYS,
  CVE_ID_MAX_LENGTH,
  CVE_ID_PATTERN,
  CveNotFoundError,
  DECLARED_CRITICALITY_VALUES,
  DEPENDENCY_GRAPH_MAX_DEPTH,
  DISMISSAL_REASON_CODE_VALUES,
  DISMISSAL_TYPE_VALUES,
  ENDPOINT_ARCH_VALUES,
  EVIDENCE_ACTIVITY_DAYS,
  EVIDENCE_HISTORY_ORIGINS,
  EVIDENCE_STATES,
  EvidenceAlreadyExistsError,
  EXPECTATION_TYPE_VALUES,
  INTEGRATION_SOURCES,
  InvalidAssetClassificationError,
  RiskScopeNotFoundError,
  SupportingAssetNotFoundError,
  TagMergeRefusedError,
  TagNameTakenError,
  TagNotFoundError,
  TECHNIQUE_AFFECTED_ASSET_SORT_KEYS,
} from '@app/module';
import { TRPCError } from '@trpc/server';
import { uuidv7 } from 'uuidv7';
import { z } from 'zod';
import type { TenantProcedure, TenantSecurityProcedure } from '../app-router-router';
import { requestFindingScoreRecompute } from '../../finding-score/finding-score-recompute-queue';
import { DERIVED_CRITICALITY_SCHEMA } from '../derived-criticality';
import { estateInput, resolveMappedOrganizationId } from '../estate';
import { pagedInput, pagedOutput } from '../pagination';
import { TIME_ZONE_INPUT } from '../time-zone';
import { router } from '../../../trpc';
import { withBadRequestOn, withConflictOn, withNotFoundOn } from '../structured-error-conflict';
import { createLogger } from '../../../utils/logger';

const { logTrace, logWarn, logFromError } = createLogger({ feature: 'supporting-assets' });

/** How many of an asset's post-quantum check verdicts its page shows. */
const TLS_PQC_VERDICT_HISTORY_LIMIT = 10;

const SUPPORTING_ASSET_SOURCE_SCHEMA = z.object({
  supportingAssetId: z.uuid(),
  connectorId: z.uuid().nullable(),
  source: z.string().nullable(),
  sourceAssetId: z.string(),
  firstSeenAt: z.date().nullable(),
  lastSeenAt: z.date().nullable(),
  reportedName: z.string().nullable(),
  reportedDescription: z.string().nullable(),
  reportedCategoryId: z.enum(ASSET_CATEGORY_VALUES),
  reportedSubcategoryId: z.enum(ASSET_SUBCATEGORY_VALUES).nullable(),
  reportedExposure: z.enum(['internet_facing', 'internal', 'unknown']),
  reportedCriticality: z.enum(ASSET_CRITICALITY_VALUES),
  /** The OpenAEV tenant and kind of the asset an OpenAEV connector registered; `null` for any other source. */
  openaevTenantId: z.string().nullable(),
  openaevAssetIsEndpoint: z.boolean().nullable(),
});

/**
 * What a person may type by hand into a family's property block, calqued on
 * `ConnectorAssetProperties` (`module/src/modules/supporting-assets/types.ts`) minus what only a
 * connector can produce: `normalizedEndpointUrl` is derived by the platform from
 * `endpointUrl` (`normalizeEndpointUrl`), and a machine's `hardwareUuid`, `directoryDeviceId`,
 * `cloudVmId`, `cloudResourceId`, `agentExternalReference` and `agentExecutorType` are identifiers
 * an inventory system assigns — nobody keys in a Defender machine id or an AWS ARN, and accepting
 * them here would only invite someone to type a value that silently never matches what the
 * connector itself reports.
 */
const MANUAL_MACHINE_PROPERTIES_SCHEMA = z.object({
  family: z.literal('machine'),
  hostname: z.string().nullable().optional(),
  ipAddresses: z.array(z.string()).nullable().optional(),
  macAddresses: z.array(z.string()).nullable().optional(),
  seenIp: z.string().nullable().optional(),
  cloudProvider: z.enum(CLOUD_PROVIDER_VALUES).nullable().optional(),
  cloudNativeType: z.string().nullable().optional(),
  cloudRegion: z.string().nullable().optional(),
  platform: z.string().nullable().optional(),
  arch: z.enum(ENDPOINT_ARCH_VALUES).nullable().optional(),
  vendor: z.string().nullable().optional(),
  model: z.string().nullable().optional(),
  operatingSystem: z.string().nullable().optional(),
  osVersion: z.string().nullable().optional(),
  isEol: z.boolean().nullable().optional(),
});

const MANUAL_AI_TARGET_PROPERTIES_SCHEMA = z.object({
  family: z.literal('ai_target'),
  provider: z.enum(AI_TARGET_PROVIDER_VALUES).nullable().optional(),
  endpointUrl: z.string().nullable().optional(),
  model: z.string().nullable().optional(),
  modality: z.enum(AI_TARGET_MODALITY_VALUES).nullable().optional(),
  systemPrompt: z.string().nullable().optional(),
});

/**
 * An identity's hand-typed block, minus the directory's own identifiers on the same ground as a
 * machine's above: the object id and both SIDs are assigned by the directory and are what the
 * matcher joins on, and `directoryType` is the directory's own record type.
 */
const MANUAL_IDENTITY_PROPERTIES_SCHEMA = z.object({
  family: z.literal('identity'),
  userPrincipalName: z.string().nullable().optional(),
  accountDomain: z.string().nullable().optional(),
  accountName: z.string().nullable().optional(),
  identityProvider: z.enum(ASSET_IDENTITY_PROVIDER_VALUES).nullable().optional(),
  department: z.string().nullable().optional(),
  jobTitle: z.string().nullable().optional(),
  isEnabled: z.boolean().nullable().optional(),
  assignedRoles: z.array(z.string()).nullable().optional(),
  privilegedPimRoles: z.array(z.string()).nullable().optional(),
});

const MANUAL_ASSET_PROPERTIES_SCHEMA = z.discriminatedUnion('family', [
  MANUAL_MACHINE_PROPERTIES_SCHEMA,
  MANUAL_AI_TARGET_PROPERTIES_SCHEMA,
  MANUAL_IDENTITY_PROPERTIES_SCHEMA,
]);

/** A group a push names: its name, and the id the customer's own system gave it when there is one. */
const ASSET_GROUP_REF_SCHEMA = z.object({
  name: z.string().min(1).max(256),
  externalReference: z.string().max(256).nullable().optional(),
});

const SUPPORTING_ASSET_LIST_ROW_SCHEMA = z.object({
  id: z.uuid(),
  tenantId: z.uuid(),
  name: z.string().nullable(),
  derivedName: z.string().nullable(),
  description: z.string().nullable(),
  ownerId: z.uuid().nullable(),
  exposure: z.enum(['internet_facing', 'internal', 'unknown']),
  categoryId: z.enum(ASSET_CATEGORY_VALUES),
  subcategoryId: z.enum(ASSET_SUBCATEGORY_VALUES).nullable(),
  criticality: z.enum(ASSET_CRITICALITY_VALUES),
  firstSeenAt: z.date().nullable(),
  lastSeenAt: z.date().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
  owner: z.object({ id: z.uuid().nullable(), name: z.string().nullable() }).nullable(),
  applicableEvidenceCount: z.number().int(),
  sources: z.array(SUPPORTING_ASSET_SOURCE_SCHEMA),
  /** The groups the asset belongs to, whoever asserted the membership, by name. */
  groups: z.array(z.object({ id: z.uuid(), name: z.string() })),
  /** Whether the row is mapped into the scope named by `membershipOrganizationId`, `false` without one. */
  mapped: z.boolean(),
  posture: z.number().int().nullable(),
  derivedCriticality: DERIVED_CRITICALITY_SCHEMA,
});

/** One finding of a CVE or a technique, on the asset it is found on. */
const AFFECTED_ASSET_ROW_SCHEMA = z.object({
  evidenceId: z.uuid(),
  supportingAssetId: z.uuid(),
  assetName: z.string().nullable(),
  assetDerivedName: z.string().nullable(),
  assetCategoryId: z.enum(ASSET_CATEGORY_VALUES),
  assetCriticality: z.enum(ASSET_CRITICALITY_VALUES),
  assetDerivedCriticality: z.enum(DECLARED_CRITICALITY_VALUES).nullable(),
  /** Null when no history row was ever written, which reads as applicable. */
  currentState: z.enum(EVIDENCE_STATES).nullable(),
  stateChangedAt: z.date().nullable(),
  stateReason: z.string().nullable(),
  stateOrigin: z.enum(EVIDENCE_HISTORY_ORIGINS).nullable(),
  dismissalType: z.enum(DISMISSAL_TYPE_VALUES).nullable(),
});

const TECHNIQUE_AFFECTED_ASSET_ROW_SCHEMA = AFFECTED_ASSET_ROW_SCHEMA.extend({
  expectationType: z.enum(EXPECTATION_TYPE_VALUES).nullable(),
  securityPlatformType: z.string().nullable(),
});

const EVIDENCE_ACTIVITY_OUTPUT = z.array(z.object({ day: z.iso.date(), count: z.number().int() })).max(EVIDENCE_ACTIVITY_DAYS);

/** The most assets one XTM One push call carries: a larger sync is cut into calls by XTM One. */
const PUSHED_ASSETS_MAX = 200;

// Not `z.coerce.date()`: it reads `"1"`, `0` and `true` as dates nobody reported.
const PUSHED_SIGHTING_SCHEMA = z.iso.datetime({ offset: true, error: 'Expected an ISO 8601 date and time with its time zone' })
  .transform((value) => new Date(value));

const PUSHED_ASSET_SCHEMA = z.object({
  /** XTM One's own asset id: the observation's stable key, so a second push updates it. */
  sourceAssetId: z.string().min(1).max(256),
  name: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  categoryId: z.enum(ASSET_CATEGORY_VALUES),
  subcategoryId: z.enum(ASSET_SUBCATEGORY_VALUES).nullable().optional(),
  criticality: z.enum(ASSET_CRITICALITY_VALUES).optional(),
  exposure: z.enum(['internet_facing', 'internal', 'unknown']).optional(),
  externalReference: z.string().nullable().optional(),
  ownerName: z.string().nullable().optional(),
  url: z.string().nullable().optional(),
  /** When XTM One's sources first and last saw the asset. A push without them clears the ones it sent before. */
  firstSeenAt: PUSHED_SIGHTING_SCHEMA.nullable().optional(),
  lastSeenAt: PUSHED_SIGHTING_SCHEMA.nullable().optional(),
  tags: z.array(z.string()).optional(),
  groups: z.array(ASSET_GROUP_REF_SCHEMA).optional(),
  /**
   * The connector records behind the XTM One asset (opencrq #767): the asset a connector observes
   * under one of them is joined first, so a pushed asset OpenAEV already reports is never duplicated.
   */
  sameAs: z.array(z.object({
    source: z.string().min(1).max(64).regex(/^[a-z0-9_.-]+$/),
    sourceAssetId: z.string().min(1).max(256),
  })).max(32).optional(),
  properties: z.object({
    hostname: z.string().nullable().optional(),
    fqdn: z.string().nullable().optional(),
    ipAddresses: z.array(z.string()).optional(),
    macAddresses: z.array(z.string()).optional(),
    hardwareUuid: z.string().nullable().optional(),
    directoryDeviceId: z.string().nullable().optional(),
    cloudResourceId: z.string().nullable().optional(),
    endpointUrl: z.string().nullable().optional(),
    directoryObjectId: z.string().nullable().optional(),
    userPrincipalName: z.string().nullable().optional(),
    cloudSid: z.string().nullable().optional(),
    onPremSid: z.string().nullable().optional(),
    operatingSystem: z.string().nullable().optional(),
    osVersion: z.string().nullable().optional(),
  }).optional(),
  /** XTM One's hint of the asset it believes this is; read for nothing, the identity matcher decides. */
  supportingAssetId: z.uuid().optional(),
});

/** A finding of XTM One's push, keyed by the tool it came from and XTM One's own id (opencrq #713). */
const PUSHED_FINDING_KEY_SCHEMA = z.object({
  source: z.string().min(1).max(64).regex(/^[a-z0-9_.-]+$/),
  externalId: z.string().min(1).max(256),
});

/** A CVE on the asset, or a weakness no CVE names (opencrq #762): exactly one of the two. */
const PUSHED_EVIDENCE_SCHEMA = PUSHED_FINDING_KEY_SCHEMA.extend({
  /** The asset as XTM One pushed it (`upsertPushedAssets`), or the OpenCRQ id a push answered. */
  asset: z.union([
    z.object({ sourceAssetId: z.string().min(1).max(256) }),
    z.object({ supportingAssetId: z.uuid() }),
  ]),
  cveId: z.string().regex(/^CVE-\d{4}-\d{4,}$/i).optional(),
  weakness: z.string().trim().min(1).max(512).optional(),
  status: z.enum(['open', 'fixed']),
  observedAt: z.coerce.date(),
  severity: z.string().max(32).nullable().optional(),
  readsVersion: z.boolean().optional(),
  externalReference: z.string().max(2048).nullable().optional(),
}).refine((finding) => (finding.cveId === undefined) !== (finding.weakness === undefined), {
  error: 'A pushed finding names exactly one of cveId and weakness',
});

export const supportingAssetsRouter = (procedure: TenantProcedure, securityProcedure: TenantSecurityProcedure) => router({
  /**
   * Folds the tenant's duplicate assets: the identity resolution re-run over every observation, each
   * group it joins merged into its oldest connector-observed asset. `dryRun` answers the plan alone.
   * Without `survivorIds` only the groups an identifier proves are merged; with it, exactly the
   * groups it names, the one way to merge a group whose assets share nothing but a hostname.
   * Idempotent; MANAGE_SECURITY, since it deletes assets.
   */
  // eslint-disable-next-line app/no-unused-router-endpoint -- an operator and XTM One call it by name; no screen calls it
  dedupeAssets: securityProcedure
    .input(z.object({ dryRun: z.boolean(), survivorIds: z.array(z.uuid()).optional() }))
    .output(z.object({
      dryRun: z.boolean(),
      assetsRead: z.number().int(),
      /** Every group found, merged or not. */
      groups: z.number().int(),
      /** The duplicates this call merged, or would merge without `dryRun`. */
      assetsMerged: z.number().int(),
      report: z.array(z.object({
        survivor: z.object({ id: z.uuid(), name: z.string().nullable(), categoryId: z.string().nullable() }),
        duplicates: z.array(z.object({
          id: z.uuid(),
          name: z.string().nullable(),
          categoryId: z.string().nullable(),
          joinedBy: z.enum(ASSET_MATCH_KEYS),
        })),
        /** A shared hostname is all that holds the group together. */
        nameOnly: z.boolean(),
        /** Whether this call merges the group, or would without `dryRun`. */
        selected: z.boolean(),
      })),
    }))
    .mutation(async ({ input, ctx: { services, origin } }) => {
      const svc = services.withOrigin(origin);
      const result = await svc.supportingAssets.dedupeTenantAssets(input);
      if (!input.dryRun && result.assetsMerged > 0) {
        // A merged asset's findings and posture are scored on the survivor now.
        await requestFindingScoreRecompute(svc, origin, origin.tenantId);
      }
      return result;
    }),
  /**
   * XTM One's findings (opencrq #713): one finding per asset and CVE, XTM One one more source on it
   * beside the connectors, so a CVE several tools report is counted once. Idempotent on the key.
   */
  // eslint-disable-next-line app/no-unused-router-endpoint -- XTM One pushes its findings through it, by name; no screen calls it
  upsertPushedEvidence: procedure
    .input(z.object({
      origin: z.literal('xtm_one'),
      findings: z.array(PUSHED_EVIDENCE_SCHEMA).max(PUSHED_ASSETS_MAX),
    }))
    .output(z.object({
      items: z.array(z.object({
        source: z.string(),
        externalId: z.string(),
        supportingAssetId: z.uuid().nullable(),
        outcome: z.enum(['matched', 'created', 'updated', 'asset_unknown']),
      })),
    }))
    .mutation(async ({ input, ctx: { services, origin } }) => ({
      items: await services.withOrigin(origin).supportingAssets.upsertPushedEvidence(input.findings),
    })),
  /** Withdraws XTM One's report of these findings; a finding another source reports stays as it is. */
  // eslint-disable-next-line app/no-unused-router-endpoint -- XTM One withdraws its findings through it, by name; no screen calls it
  withdrawPushedEvidence: procedure
    .input(z.object({
      origin: z.literal('xtm_one'),
      findings: z.array(PUSHED_FINDING_KEY_SCHEMA).max(PUSHED_ASSETS_MAX),
    }))
    .output(z.object({ withdrawn: z.number().int(), closed: z.number().int() }))
    .mutation(({ input, ctx: { services, origin } }) =>
      services.withOrigin(origin).supportingAssets.withdrawPushedEvidence(input.findings)),
  /**
   * An XTM One push (opencrq #669): each asset is resolved through the identity matcher against the
   * tenant's assets, so a host another source already reports is joined, never duplicated. Assets one
   * `sameAs` proves to be the same are folded for good, which leaves its trace in the log.
   */
  // eslint-disable-next-line app/no-unused-router-endpoint -- XTM One pushes its assets through it, by name; no screen calls it
  upsertPushedAssets: procedure
    .input(z.object({
      origin: z.literal('xtm_one'),
      assets: z.array(PUSHED_ASSET_SCHEMA).max(PUSHED_ASSETS_MAX),
    }))
    .output(z.object({
      items: z.array(z.object({
        sourceAssetId: z.string(),
        supportingAssetId: z.uuid(),
        outcome: z.enum(['matched', 'created', 'updated']),
      })),
    }))
    .mutation(async ({ input, ctx: { services, origin } }) => {
      const assets = input.assets.map(({ supportingAssetId: _hint, ...asset }) => asset);
      const svc = services.withOrigin(origin);
      const { items, folds, refusedFolds, failedFolds } = await withBadRequestOn(InvalidAssetClassificationError, () => svc.supportingAssets.upsertPushedAssets(assets));
      const { tenantId } = origin;
      for (const { group, survivorId, foldedIds } of folds) {
        logTrace('Assets one push names as the same folded', { tenantId, survivorId, foldedIds, pushedAsset: group.pushedId, records: group.recordKeys });
      }
      for (const { group, reason } of refusedFolds) {
        logWarn('Assets one push names as the same kept apart', { tenantId, reason, assetIds: group.assetIds, pushedAsset: group.pushedId, records: group.recordKeys });
      }
      for (const { group, error } of failedFolds) {
        logFromError(error, 'Assets one push names as the same not folded', { tenantId, assetIds: group.assetIds, pushedAsset: group.pushedId, records: group.recordKeys });
      }
      if (folds.length > 0) {
        await requestFindingScoreRecompute(svc, origin, tenantId);
      }
      return { items };
    }),
  /**
   * Where each XTM One asset now lives (opencrq #769): a merge moves XTM One's observation onto the
   * survivor, so XTM One reads this before it updates a stored id and re-points a merged-away one.
   * An asset XTM One never pushed, or withdrew, is absent from `items`.
   */
  // eslint-disable-next-line app/no-unused-router-endpoint -- XTM One re-points its stored ids through it, by name; no screen calls it
  resolvePushedAssets: procedure
    .input(z.object({
      origin: z.literal('xtm_one'),
      sourceAssetIds: z.array(z.string().min(1).max(256)).max(PUSHED_ASSETS_MAX),
    }))
    .output(z.object({
      items: z.array(z.object({ sourceAssetId: z.string(), supportingAssetId: z.uuid() })),
    }))
    .query(async ({ input, ctx: { services, origin } }) => ({
      items: await services.withOrigin(origin).supportingAssets.resolvePushedAssets(input.sourceAssetIds),
    })),
  /** Withdraws XTM One's observation of these assets; an asset another source reports stays. */
  // eslint-disable-next-line app/no-unused-router-endpoint -- XTM One withdraws its assets through it, by name; no screen calls it
  withdrawPushedAssets: procedure
    .input(z.object({
      origin: z.literal('xtm_one'),
      sourceAssetIds: z.array(z.string().min(1).max(256)).max(PUSHED_ASSETS_MAX),
    }))
    .mutation(({ input, ctx: { services, origin } }) =>
      services.withOrigin(origin).supportingAssets.withdrawPushedAssets(input.sourceAssetIds)),
  createSupportingAsset: procedure
    .input(z.object({
      id: z.uuid(),
      name: z.string().nullable(),
      description: z.string().nullable(),
      ownerId: z.uuid().nullable().optional(),
      /** The owner as text (an XTM One push): resolved to a member of the tenant, kept as `linkedPerson`. */
      ownerName: z.string().nullable().optional(),
      exposure: z.enum(['internet_facing', 'internal', 'unknown']),
      categoryId: z.enum(ASSET_CATEGORY_VALUES),
      subcategoryId: z.enum(ASSET_SUBCATEGORY_VALUES).nullable().optional(),
      criticality: z.enum(ASSET_CRITICALITY_VALUES).optional(),
      url: z.string().nullable().optional(),
      linkedPerson: z.string().nullable().optional(),
      properties: MANUAL_ASSET_PROPERTIES_SCHEMA.optional(),
      tagNames: z.array(z.string()).optional(),
      /** The groups the caller puts the asset in, by name and optional external reference; replaces the caller's own memberships. */
      groups: z.array(ASSET_GROUP_REF_SCHEMA).optional(),
    }).extend(estateInput.shape))
    .mutation(async ({ input, ctx: { services, origin } }) => {
      const { organizationId, ...values } = input;
      const svc = services.withOrigin(origin);
      const mapIntoOrganizationId = await resolveMappedOrganizationId(svc, organizationId);
      return withBadRequestOn(InvalidAssetClassificationError, () =>
        svc.supportingAssets.createSupportingAsset({ ...values, mapIntoOrganizationId }));
    }),
  updateSupportingAsset: procedure
    .input(z.object({
      id: z.uuid(),
      name: z.string().nullable().optional(),
      description: z.string().nullable().optional(),
      ownerId: z.uuid().nullable().optional(),
      /** The owner as text (an XTM One push): resolved to a member of the tenant, kept as `linkedPerson`. */
      ownerName: z.string().nullable().optional(),
      exposure: z.enum(['internet_facing', 'internal', 'unknown']).optional(),
      categoryId: z.enum(ASSET_CATEGORY_VALUES).optional(),
      subcategoryId: z.enum(ASSET_SUBCATEGORY_VALUES).nullable().optional(),
      criticality: z.enum(ASSET_CRITICALITY_VALUES).optional(),
      url: z.string().nullable().optional(),
      linkedPerson: z.string().nullable().optional(),
      properties: MANUAL_ASSET_PROPERTIES_SCHEMA.optional(),
      tagNames: z.array(z.string()).optional(),
      /** The groups the caller puts the asset in, by name and optional external reference; replaces the caller's own memberships. */
      groups: z.array(ASSET_GROUP_REF_SCHEMA).optional(),
    }))
    .mutation(async ({ input, ctx: { services, origin } }) => {
      const { id, ...values } = input;
      return withNotFoundOn(SupportingAssetNotFoundError, () => withBadRequestOn(InvalidAssetClassificationError, () =>
        services.withOrigin(origin).supportingAssets.updateSupportingAsset(id, values)));
    }),
  deleteSupportingAssets: procedure
    .input(z.array(z.uuid()))
    .mutation(async ({ input, ctx: { services, origin } }) => {
      const svc = services.withOrigin(origin);
      const deleted = await svc.supportingAssets.deleteSupportingAssets(input);
      return deleted;
    }),
  getSupportingAsset: procedure
    .input(z.object({ id: z.uuid() }))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin)
      .supportingAssets.getSupportingAsset(input.id)),
  getCriticalityDetails: procedure
    .input(z.object({ id: z.uuid() }))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin)
      .supportingAssets.getCriticalityDetails(input.id)),
  /**
   * The asset's OpenAEV test results as the OpenAEV sync stored them: the OpenAEV findings whose
   * latest test held (`success`) and whose latest test found the asset exposed (`failed`); `null`
   * while no OpenAEV test spoke about the asset. Read under the caller's tenant isolation and never
   * live from OpenAEV: a user-facing procedure never sends the deployment's connector token, so a
   * user sees only what the sync brought into this tenant (CTEM data segregation, opencrq #24).
   */
  getOpenaevPosture: procedure
    .input(z.object({ supportingAssetId: z.uuid() }))
    .output(z.object({ success: z.number().int(), failed: z.number().int() }).nullable())
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin).openaevConnector.getStoredPosture(input.supportingAssetId)),
  /**
   * The asset's latest vulnerability scan as the OpenAEV sync stored it (opencrq #332): when the
   * scanner last looked at it, which scanner, and whether it found anything (`clean` or `findings`);
   * `null` while no scan of the asset was imported. A clean scan writes no finding, so this is what
   * tells a scanned asset from one nobody scans. Read under the caller's tenant isolation.
   */
  // eslint-disable-next-line app/no-unused-router-endpoint -- XTM One's CTEM cases read it through their OpenCRQ tool, by name; the asset screen slice follows the UX review
  getLastScan: procedure
    .input(z.object({ supportingAssetId: z.uuid() }))
    .output(z.object({
      evaluatedAt: z.date(),
      result: z.enum(['clean', 'findings']),
      scenarioId: z.string(),
      scenarioName: z.string().nullable(),
      platformTypes: z.array(z.string()),
    }).nullable())
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin).openaevConnector.getLastScan(input.supportingAssetId)),
  /**
   * The asset's latest verdict of OpenAEV's post-quantum TLS check (`tls-pqc`) as the sync stored
   * it: passed, failed or skipped, the inject it comes from and its finish date, whether the check's
   * own trace said it or it was deduced, and the OpenAEV asset and tenant it was read on, with
   * whether a later sync found the inject deleted. `null` while no such check reached the asset.
   */
  getTlsPqcVerdict: procedure
    .input(z.object({ supportingAssetId: z.uuid() }))
    .output(z.object({
      verdict: z.enum(CHECK_VERDICTS),
      source: z.enum(CHECK_VERDICT_SOURCES),
      checkedAt: z.date(),
      injectId: z.string(),
      simulationId: z.string().nullable(),
      openaevAssetId: z.string(),
      openaevTenantId: z.string().nullable(),
      openaevAssetIsEndpoint: z.boolean(),
      injectGone: z.boolean(),
    }).nullable())
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin)
      .openaevConnector.getLatestCheckVerdict(input.supportingAssetId, 'tls-pqc')),
  // bounded-by: TLS_PQC_VERDICT_HISTORY_LIMIT verdicts of one asset
  getTlsPqcVerdictHistory: procedure
    .input(z.object({ supportingAssetId: z.uuid() }))
    .output(z.array(z.object({
      verdict: z.enum(CHECK_VERDICTS),
      source: z.enum(CHECK_VERDICT_SOURCES),
      checkedAt: z.date(),
      injectId: z.string(),
      simulationId: z.string().nullable(),
      openaevAssetId: z.string(),
      openaevTenantId: z.string().nullable(),
      openaevAssetIsEndpoint: z.boolean(),
      injectGone: z.boolean(),
    })).max(TLS_PQC_VERDICT_HISTORY_LIMIT))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin)
      .openaevConnector.getCheckVerdictHistory(input.supportingAssetId, 'tls-pqc', TLS_PQC_VERDICT_HISTORY_LIMIT)),
  /**
   * What a finding on the asset can reach along the attack paths OpenAEV showed (the hops proven or
   * inferred, stale ones left out) and the primary assets behind them: the blast radius XTM One
   * shows on a CTEM case. Read under the caller's tenant isolation from what the sync stored.
   */
  // eslint-disable-next-line app/no-unused-router-endpoint -- XTM One's CTEM cases read it through their OpenCRQ tool, by name
  getAttackPathReach: procedure
    .input(z.object({ supportingAssetId: z.uuid() }))
    .query(({ input, ctx: { services, origin } }) => withNotFoundOn(SupportingAssetNotFoundError, () => services.withOrigin(origin)
      .assetDependencies.getAttackPathReach(input.supportingAssetId))),
  getSupportingAssetRelationGraph: procedure
    .input(z.object({
      supportingAssetId: z.uuid(),
      depth: z.number().int().min(1).max(DEPENDENCY_GRAPH_MAX_DEPTH).default(1),
    }))
    .query(({ input, ctx: { services, origin } }) => withNotFoundOn(SupportingAssetNotFoundError, () => services.withOrigin(origin)
      .assetDependencies.getSupportingAssetRelationGraph(input.supportingAssetId, input.depth))),

  /** Server-paged, searched and source-filtered — the contract `findingScore.listScoredFindings` already uses. */
  listSupportingAssets: procedure
    .input(pagedInput(ASSET_SORT_KEYS).extend(estateInput.shape).extend({
      search: z.string().nullable().default(null),
      // 'user' names an asset with no connector observation, not a connector: a real sentinel, not
      // a hole in the vocabulary.
      source: z.enum([...INTEGRATION_SOURCES, 'user']).nullable().default(null),
      categoryId: z.enum(ASSET_CATEGORY_VALUES).nullable().default(null),
      /** `except` is what brings the machines back once the identities have buried them. */
      categoryMode: z.enum(['only', 'except']).default('only'),
      /** The assets of one group only, whoever asserted the membership. */
      groupId: z.uuid().nullable().default(null),
      /** Never a narrowing: the scope each row reports its membership of, and what the `mapped` sort raises. */
      membershipOrganizationId: z.uuid().nullable().default(null),
    }))
    .output(pagedOutput(SUPPORTING_ASSET_LIST_ROW_SCHEMA).extend({
      /** Every observation behind the matching assets — never just the current page's own. */
      totalObservations: z.number().int(),
      /** The estate the page is drawn from, before the search, the source and the category filters narrow it. */
      estateTotal: z.number().int(),
    }))
    .query(async ({ input, ctx: { services, origin } }) => {
      const svc = services.withOrigin(origin);
      return svc.supportingAssets.listSupportingAssets({
        page: input.page,
        limit: input.limit,
        search: input.search,
        source: input.source,
        categoryId: input.categoryId,
        categoryMode: input.categoryMode,
        groupId: input.groupId,
        mappedToOrganizationId: await resolveMappedOrganizationId(svc, input.organizationId),
        membershipOrganizationId: input.membershipOrganizationId,
        sortBy: input.sortBy ?? 'name',
        sortDesc: input.sortDesc,
      });
    }),

  /** Every source that has written an asset in the estate the page reads, with its own count — never a hardcoded connector list. */
  // bounded-by: INTEGRATION_SOURCES, one row per connector plus one for assets no connector wrote
  getAssetCountsBySource: procedure
    .input(estateInput)
    .output(z.array(z.object({ source: z.string(), assetCount: z.number().int() })))
    .query(async ({ input, ctx: { services, origin } }) => {
      const svc = services.withOrigin(origin);
      return svc.supportingAssets.getAssetCountsBySource(await resolveMappedOrganizationId(svc, input.organizationId));
    }),

  /** The tenant's asset groups with their distinct asset count, for the group filter and column. */
  // eslint-disable-next-line app/no-unbounded-list-query -- grows with the tenant's groups (users, XTM One, the OpenAEV sync)
  listAssetGroups: procedure
    .output(z.array(z.object({
      id: z.uuid(), name: z.string(), description: z.string().nullable(), externalReference: z.string().nullable(), fromConnector: z.boolean(), assetCount: z.number().int(),
    })))
    .query(({ ctx: { services, origin } }) => services.withOrigin(origin).supportingAssets.listAssetGroups()),

  /** The tenant's whole tag vocabulary, for a tag picker to offer — not just what one asset already carries. */
  // eslint-disable-next-line app/no-unbounded-list-query -- grows with the tenant's tags, written by users and the OpenAEV sync
  listTags: procedure
    .output(z.array(z.object({ id: z.uuid(), name: z.string(), color: z.string().nullable() })))
    .query(({ ctx: { services, origin } }) => services.withOrigin(origin).supportingAssets.listTags()),

  /** Every tag of the tenant, merged ones included, for the tag management page. */
  // eslint-disable-next-line app/no-unbounded-list-query -- grows with the tenant's tags, merged ones included
  listManagedTags: procedure
    .output(z.array(z.object({
      id: z.uuid(),
      name: z.string(),
      color: z.string().nullable(),
      mergedIntoTagId: z.uuid().nullable(),
      mergedAt: z.date().nullable(),
      assetCount: z.number().int(),
      sources: z.array(z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('manual') }),
        z.object({ kind: z.literal('xtm_one') }),
        z.object({ kind: z.literal('connector'), source: z.enum(INTEGRATION_SOURCES), reportedName: z.string() }),
      ])),
    })))
    .query(({ ctx: { services, origin } }) => services.withOrigin(origin).supportingAssets.listManagedTags()),

  renameTag: procedure
    .input(z.object({ tagId: z.uuid(), name: z.string().trim().min(1) }))
    .mutation(({ input, ctx: { services, origin } }) => withNotFoundOn(TagNotFoundError, () =>
      withConflictOn(TagNameTakenError, () =>
        services.withOrigin(origin).supportingAssets.renameTag(input.tagId, input.name)))),

  mergeTag: procedure
    .input(z.object({ tagId: z.uuid(), targetTagId: z.uuid() }))
    .mutation(({ input, ctx: { services, origin } }) => withNotFoundOn(TagNotFoundError, () =>
      withBadRequestOn(TagMergeRefusedError, () =>
        services.withOrigin(origin).supportingAssets.mergeTag(input.tagId, input.targetTagId)))),

  unmergeTag: procedure
    .input(z.object({ tagId: z.uuid() }))
    .mutation(({ input, ctx: { services, origin } }) => withNotFoundOn(TagNotFoundError, () =>
      withBadRequestOn(TagMergeRefusedError, () =>
        services.withOrigin(origin).supportingAssets.unmergeTag(input.tagId)))),

  deleteTag: procedure
    .input(z.object({ tagId: z.uuid() }))
    .mutation(({ input, ctx: { services, origin } }) => withNotFoundOn(TagNotFoundError, () =>
      services.withOrigin(origin).supportingAssets.deleteTag(input.tagId))),

  /** Clears every hand-set value on the asset and re-derives it from its observations. */
  resyncSupportingAssetWithConnectors: procedure
    .input(z.object({ id: z.uuid() }))
    .mutation(async ({ input, ctx: { services, origin } }) => {
      const svc = services.withOrigin(origin);
      await svc.supportingAssets.resyncSupportingAssetWithConnectors(input.id);
      await requestFindingScoreRecompute(svc, origin, origin.tenantId);
    }),

  createAssetEvidence: procedure
    .input(z.object({
      supportingAssetId: z.uuid(),
      // A CVE row, or a published CVE id, which brings a CVE the tenant does not hold yet into its
      // scope. XTM One sends the row it read from `cve.search`.
      cveId: z.union([
        z.uuid().transform((rowId) => ({ rowId })),
        z.string().trim().toUpperCase().max(CVE_ID_MAX_LENGTH).regex(CVE_ID_PATTERN).transform((publishedId) => ({ publishedId })),
      ]),
    }))
    .mutation(({ input, ctx: { services, origin, user } }) => {
      if (!user) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }
      const svc = services.withOrigin(origin);
      return withNotFoundOn(SupportingAssetNotFoundError, () => withNotFoundOn(CveNotFoundError, () =>
        withConflictOn(EvidenceAlreadyExistsError, () => svc.supportingAssets.createEvidence({
          id: uuidv7(),
          supportingAssetId: input.supportingAssetId,
          cve: input.cveId,
          mitreTechniqueId: null,
          expectationType: null,
          userId: user.id,
          changedByUserId: user.id,
        }))));
    }),

  deleteAssetEvidence: procedure
    .input(z.object({ evidenceId: z.uuid() }))
    .mutation(({ input, ctx: { services, origin, user } }) => {
      if (!user) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }
      return withConflictOn(ConnectorBackedEvidenceError, () =>
        services.withOrigin(origin).supportingAssets.deleteEvidence({ evidenceId: input.evidenceId }));
    }),

  updateEvidenceState: procedure
    .input(z.discriminatedUnion('state', [
      z.object({ evidenceId: z.uuid(), state: z.literal('applicable') }),
      z.object({
        evidenceId: z.uuid(),
        state: z.literal('dismissed'),
        dismissalType: z.enum(DISMISSAL_TYPE_VALUES),
        reasonCode: z.enum(DISMISSAL_REASON_CODE_VALUES),
        reason: z.string().trim().min(1).max(2000),
      }),
    ]))
    .mutation(async ({ input, ctx: { services, origin, user } }) => {
      if (!user) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }
      const svc = services.withOrigin(origin);
      if (input.state === 'dismissed') {
        await svc.supportingAssets.dismissEvidence({
          evidenceId: input.evidenceId,
          dismissalType: input.dismissalType,
          reasonCode: input.reasonCode,
          reason: input.reason,
          changedByUserId: user.id,
        });
        return;
      }
      await svc.supportingAssets.markEvidenceApplicable({
        evidenceId: input.evidenceId,
        changedByUserId: user.id,
      });
    }),
  resetEvidenceState: procedure
    .input(z.object({ evidenceId: z.uuid() }))
    .mutation(({ input, ctx: { services, origin, user } }) => {
      if (!user) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }
      return services.withOrigin(origin).supportingAssets.resetEvidenceState({
        evidenceId: input.evidenceId,
        changedByUserId: user.id,
      });
    }),

  getEvidenceDetail: procedure
    .input(z.object({ evidenceId: z.uuid() }))
    .query(({ input, ctx: { services, origin } }) =>
      services.withOrigin(origin).supportingAssets.getEvidenceDetail(input.evidenceId)),

  // bounded-by: the ATT&CK catalogue, each technique once whatever number of results it has
  getApplicableTechniquesForAsset: procedure
    .input(z.object({ assetId: z.uuid() }))
    .output(z.array(z.object({ id: z.uuid(), externalId: z.string(), name: z.string() })))
    .query(({ input, ctx: { services, origin } }) =>
      services.withOrigin(origin).supportingAssets.getApplicableTechniquesForAsset(input.assetId)),

  // bounded-by: EVIDENCE_ACTIVITY_DAYS, one point per day the heatmap draws
  getEvidenceActivityForAsset: procedure
    .input(z.object({ assetId: z.uuid(), timeZone: TIME_ZONE_INPUT }))
    .output(EVIDENCE_ACTIVITY_OUTPUT)
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin)
      .supportingAssets.getEvidenceActivity({ supportingAssetId: input.assetId }, input.timeZone)),

  // bounded-by: EVIDENCE_ACTIVITY_DAYS, one point per day the heatmap draws
  getEvidenceActivityForCve: procedure
    .input(estateInput.extend({ cveId: z.string().min(1), timeZone: TIME_ZONE_INPUT }))
    .output(EVIDENCE_ACTIVITY_OUTPUT)
    .query(async ({ input, ctx: { services, origin } }) => {
      const svc = services.withOrigin(origin);
      return svc.supportingAssets.getEvidenceActivity(
        { cveId: input.cveId },
        input.timeZone,
        await resolveMappedOrganizationId(svc, input.organizationId),
      );
    }),

  // bounded-by: EVIDENCE_ACTIVITY_DAYS, one point per day the heatmap draws
  getEvidenceActivityForTechnique: procedure
    .input(z.object({ mitreTechniqueId: z.uuid(), timeZone: TIME_ZONE_INPUT }))
    .output(EVIDENCE_ACTIVITY_OUTPUT)
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin)
      .supportingAssets.getEvidenceActivity({ mitreTechniqueId: input.mitreTechniqueId }, input.timeZone)),

  getEvidencesForCve: procedure
    .input(pagedInput(CVE_AFFECTED_ASSET_SORT_KEYS).extend({ cveId: z.string().min(1) }))
    .output(pagedOutput(AFFECTED_ASSET_ROW_SCHEMA))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin)
      .supportingAssets.listAffectedAssets({
        flaw: { cveId: input.cveId },
        page: input.page,
        limit: input.limit,
        sortBy: input.sortBy ?? 'assetName',
        sortDesc: input.sortDesc,
      })),

  getEvidencesForTechnique: procedure
    .input(pagedInput(TECHNIQUE_AFFECTED_ASSET_SORT_KEYS).extend({ mitreTechniqueId: z.uuid() }))
    .output(pagedOutput(TECHNIQUE_AFFECTED_ASSET_ROW_SCHEMA))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin)
      .supportingAssets.listAffectedAssets({
        flaw: { mitreTechniqueId: input.mitreTechniqueId },
        page: input.page,
        limit: input.limit,
        sortBy: input.sortBy ?? 'assetName',
        sortDesc: input.sortDesc,
      })),

  // bounded-by: one category's ATT&CK techniques, seeded per tenant with no write path
  getTechniquesByCategory: procedure
    .input(z.object({ categoryId: z.enum(ASSET_CATEGORY_VALUES) }))
    .output(z.array(z.object({ id: z.string(), externalId: z.string(), name: z.string(), isSubtechnique: z.boolean() })))
    .query(({ input, ctx: { services, origin } }) =>
      services.withOrigin(origin).attackSurfaces.getApplicableTechniques(input.categoryId)),

  // bounded-by: ASSET_CATEGORY_VALUES, one count per category
  getTechniqueCountPerCategory: procedure
    .output(z.array(z.object({ categoryId: z.enum(ASSET_CATEGORY_VALUES), techniqueCount: z.number().int() })))
    .query(({ ctx: { services, origin } }) =>
      services.withOrigin(origin).attackSurfaces.getApplicableTechniqueCountPerCategory()),

  getProtectingControls: procedure
    .input(z.object({ supportingAssetId: z.uuid(), organizationId: z.uuid().nullish() }))
    .query(({ input, ctx: { services, origin } }) => withNotFoundOn(SupportingAssetNotFoundError, () => withNotFoundOn(RiskScopeNotFoundError, () =>
      services.withOrigin(origin).controlValidation.getAssetProtectingControls(input.supportingAssetId, input.organizationId)))),

  // bounded-by: ASSET_SUBCATEGORY_VALUES, plus one row per category for assets with no subcategory
  getAssetCountBySubcategory: procedure
    .input(estateInput)
    .output(z.array(z.object({
      categoryId: z.enum(ASSET_CATEGORY_VALUES),
      subcategoryId: z.enum(ASSET_SUBCATEGORY_VALUES).nullable(),
      assetCount: z.number().int(),
    })))
    .query(async ({ input, ctx: { services, origin } }) => {
      const svc = services.withOrigin(origin);
      return svc.supportingAssets.getAssetCountBySubcategory(await resolveMappedOrganizationId(svc, input.organizationId));
    }),

});
