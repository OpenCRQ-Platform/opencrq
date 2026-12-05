import { z } from 'zod';
import { uuidv7 } from 'uuidv7';
import type { MisconfigurationKind } from '@app/module';

/** What the injector contract of a `tls-pqc` inject names as its injector: the check is recognised by it, never by its ATT&CK tag. */
export const TLS_PQC_INJECTOR_TYPE = 'openaev_tls_pqc';

/** The statuses of an inject that has not run to its end. */
const UNFINISHED_STATUSES = new Set(['DRAFT', 'QUEUING', 'EXECUTING', 'PENDING']);

/** `GET /injects/{id}`, the parts a `tls-pqc` reading needs: its contract's injector, its status and its targets. */
export const openaevInjectDetailSchema = z.looseObject({
  inject_id: z.string(),
  inject_title: z.string().nullable().optional(),
  inject_exercise: z.string().nullable().optional(),
  inject_injector_contract: z.looseObject({
    injector_contract_injector_type: z.string().nullable().optional(),
  }).nullable().optional(),
  inject_status: z.looseObject({
    status_name: z.string().nullable().optional(),
    tracking_end_date: z.string().nullable().optional(),
  }).nullable().optional(),
  inject_assets: z.array(z.string()).nullable().optional(),
  inject_asset_groups: z.array(z.string()).nullable().optional(),
});
export type OpenaevInjectDetail = z.infer<typeof openaevInjectDetailSchema>;

/** One row of an inject search (`InjectResultOutput`): atomic testings and the injects of a simulation. */
export const openaevInjectResultSchema = z.looseObject({
  inject_id: z.string(),
  inject_type: z.string().nullable().optional(),
  inject_updated_at: z.string().nullable().optional(),
});
export type OpenaevInjectResult = z.infer<typeof openaevInjectResultSchema>;

export const openaevSimulationSchema = z.looseObject({
  exercise_id: z.string(),
  exercise_updated_at: z.string().nullable().optional(),
});

/** `RelatedFindingOutput`, as `POST /findings/injects/{id}/search` serves it. */
export const openaevInjectFindingSchema = z.looseObject({
  finding_id: z.string(),
  finding_type: z.string().nullable().optional(),
  finding_value: z.string().nullable().optional(),
  finding_assets: z.array(z.looseObject({ asset_id: z.string() })).default([]),
});
export type OpenaevInjectFinding = z.infer<typeof openaevInjectFindingSchema>;

const KIND_BY_STATUS: Record<string, MisconfigurationKind> = {
  'handshake failed': 'handshake_failed',
  'no hybrid key exchange': 'no_hybrid_key_exchange',
  'legacy protocol': 'legacy_protocol',
  'no tls 1.3': 'no_tls13',
  'ca on p-256': 'ca_on_p256',
  'key below transition floor': 'key_below_transition_floor',
  'not checked': 'not_checked',
};

const TRAILING_STATUS = /\s*\[([^[\]]+)\]\s*$/;
// The injector names the endpoint first, an IPv6 host in brackets: `host:443: ...`, `[::1]:443: ...`.
const LEADING_PORT = /^(?:\[[^\]]+\]|[^\s:[\]]+):(\d{1,5}):/;

export interface TlsPqcDefect {
  kind: MisconfigurationKind,
  port: number | null,
  /** The injector's own sentence, the endpoint first. */
  line: string,
}

/**
 * The defect a `tls-pqc` finding value names. The injector writes it `line [kind]`, the kind being
 * one of its fixed statuses; a value whose bracket names none of them is not one of its defects.
 */
export const parseTlsPqcFindingValue = (value: string | null | undefined): TlsPqcDefect | null => {
  const trimmed = value?.trim() ?? '';
  const status = TRAILING_STATUS.exec(trimmed);
  if (!status) {
    return null;
  }
  const kind = KIND_BY_STATUS[status[1].trim().toLowerCase()];
  if (kind === undefined) {
    return null;
  }
  const line = trimmed.slice(0, status.index).trim();
  const portText = LEADING_PORT.exec(line)?.[1];
  const port = portText === undefined ? null : Number(portText);
  return { kind, port: port !== null && port >= 1 && port <= 65_535 ? port : null, line };
};

/** One finished `tls-pqc` inject, with what it targeted and what it reported. */
export interface TlsPqcInjectRun {
  injectId: string,
  simulationId: string | null,
  finishedAt: Date,
  /** An inject in error may have checked nothing: only the assets it reported a finding on were checked. */
  failed: boolean,
  targetAssetIds: ReadonlyArray<string>,
  targetAssetGroupIds: ReadonlyArray<string>,
  findings: ReadonlyArray<OpenaevInjectFinding>,
}

/** The run of a `tls-pqc` inject that went to its end, or null for any other inject or one not finished. */
export const toTlsPqcInjectRun = (
  inject: OpenaevInjectDetail,
  findings: ReadonlyArray<OpenaevInjectFinding>,
): TlsPqcInjectRun | null => {
  if (inject.inject_injector_contract?.injector_contract_injector_type !== TLS_PQC_INJECTOR_TYPE) {
    return null;
  }
  const status = inject.inject_status?.status_name?.toUpperCase() ?? null;
  const endDate = inject.inject_status?.tracking_end_date;
  if (status === null || UNFINISHED_STATUSES.has(status) || !endDate) {
    return null;
  }
  const finishedAt = new Date(endDate);
  if (Number.isNaN(finishedAt.getTime())) {
    return null;
  }
  return {
    injectId: inject.inject_id,
    simulationId: inject.inject_exercise ?? null,
    finishedAt,
    failed: status === 'ERROR',
    targetAssetIds: inject.inject_assets ?? [],
    targetAssetGroupIds: inject.inject_asset_groups ?? [],
    findings,
  };
};

/** The OpenAEV assets one run checked: its targets, directly or through a group, and any asset it reported on. */
export const assetsCheckedBy = (
  run: TlsPqcInjectRun,
  groupMembers: ReadonlyMap<string, ReadonlyArray<string>>,
): Set<string> => {
  const reported = run.findings.flatMap((finding) => finding.finding_assets.map(({ asset_id: assetId }) => assetId));
  if (run.failed) {
    return new Set(reported);
  }
  return new Set([
    ...run.targetAssetIds,
    ...run.targetAssetGroupIds.flatMap((groupId) => groupMembers.get(groupId) ?? []),
    ...reported,
  ]);
};

/**
 * The latest finished `tls-pqc` run of each OpenAEV asset among `runs`, by finish date, the inject id
 * settling a tie. A target with no asset (a manual one) names no asset, so it is in no entry.
 */
export const latestTlsPqcRunPerAsset = (
  runs: ReadonlyArray<TlsPqcInjectRun>,
  groupMembers: ReadonlyMap<string, ReadonlyArray<string>>,
): Map<string, TlsPqcInjectRun> => {
  const latest = new Map<string, TlsPqcInjectRun>();
  for (const run of runs) {
    for (const assetId of assetsCheckedBy(run, groupMembers)) {
      const current = latest.get(assetId);
      if (current === undefined
        || run.finishedAt.getTime() > current.finishedAt.getTime()
        || (run.finishedAt.getTime() === current.finishedAt.getTime() && run.injectId > current.injectId)) {
        latest.set(assetId, run);
      }
    }
  }
  return latest;
};

/** The scope a `tls-pqc` source is reported and enumerated under: the OpenAEV asset, since two folded onto one OpenCRQ asset are checked apart. */
export const tlsPqcScope = (openaevAssetId: string): string => `tls-pqc:${openaevAssetId}`;

export interface MisconfigurationEvidenceRow {
  id: string,
  supportingAssetId: string,
  cveId: null,
  mitreTechniqueId: null,
  expectationType: null,
  misconfigurationCheck: 'tls-pqc',
  misconfigurationKind: MisconfigurationKind,
  misconfigurationPort: number | null,
  isExposed: true,
  securityPlatformType: null,
  evaluatedAt: Date,
  sourceScenarioId: null,
  sourceScenarioName: null,
  sourceSimulationId: string | null,
  sourceInjectId: string,
  connectorId: string,
  sourceFindingId: string,
  externalReference: string,
  scope: string,
  reason: string,
}

/**
 * The misconfiguration rows one run reports on one OpenAEV asset, one per (kind, port): two findings
 * of one kind on one port, such as two legacy protocols, are one defect to fix. A finding whose value
 * names no defect of the check is left out.
 */
export const buildTlsPqcEvidenceRows = (params: {
  run: TlsPqcInjectRun,
  openaevAssetId: string,
  supportingAssetId: string,
  connectorId: string,
}): Array<MisconfigurationEvidenceRow> => {
  const { run, openaevAssetId, supportingAssetId, connectorId } = params;
  const rows = new Map<string, MisconfigurationEvidenceRow>();
  for (const finding of run.findings) {
    if (!finding.finding_assets.some(({ asset_id: assetId }) => assetId === openaevAssetId)) {
      continue;
    }
    const defect = parseTlsPqcFindingValue(finding.finding_value);
    if (defect === null) {
      continue;
    }
    const key = `${defect.kind}:${defect.port ?? ''}`;
    if (rows.has(key)) {
      continue;
    }
    rows.set(key, {
      id: uuidv7(),
      supportingAssetId,
      cveId: null,
      mitreTechniqueId: null,
      expectationType: null,
      misconfigurationCheck: 'tls-pqc',
      misconfigurationKind: defect.kind,
      misconfigurationPort: defect.port,
      isExposed: true,
      securityPlatformType: null,
      evaluatedAt: run.finishedAt,
      sourceScenarioId: null,
      sourceScenarioName: null,
      sourceSimulationId: run.simulationId,
      sourceInjectId: run.injectId,
      connectorId,
      // Stable across runs, unlike OpenAEV's finding id, which is new with every inject.
      sourceFindingId: `${openaevAssetId}:tls-pqc:${key}`,
      externalReference: finding.finding_id,
      scope: tlsPqcScope(openaevAssetId),
      reason: defect.line,
    });
  }
  return [...rows.values()];
};
