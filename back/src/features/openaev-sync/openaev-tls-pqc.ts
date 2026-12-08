import { z } from 'zod';
import { uuidv7 } from 'uuidv7';
import type { CheckVerdict, CheckVerdictSource, MisconfigurationKind } from '@app/module';
import { TLS_PQC_INJECTOR_TYPE, UNRECOGNISED_LINE_KIND } from '@app/module';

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

/**
 * The exposures the injector reports as `cve` findings since injectors #599: the finding value is the
 * exposure id alone, the endpoint staying out of it (OpenAEV's CVE output keeps `id` as the value).
 */
const KIND_BY_EXPOSURE_ID: Record<string, MisconfigurationKind> = {
  'TLS-PQC-CLASSICAL-KEY-EXCHANGE': 'no_hybrid_key_exchange',
  'TLS-PQC-LEGACY-PROTOCOL': 'legacy_protocol',
};

/**
 * The injector's fixed wording of each finding line since injectors #599, tested in order on the
 * line after its endpoint: `weakness` findings (a certificate weak today) and `text` notes carry the
 * line alone, with no trailing kind. A weak certificate is tested before the transition floor, the
 * injector never writing both for one certificate.
 */
const KIND_BY_WORDING: ReadonlyArray<readonly [RegExp, MisconfigurationKind]> = [
  [/^TLS handshake failed\b/i, 'handshake_failed'],
  [/^hybrid post-quantum key exchange \S+ not negotiated\b/i, 'no_hybrid_key_exchange'],
  [/^legacy protocol \S+ accepted$/i, 'legacy_protocol'],
  [/^TLS 1\.3 not supported$/i, 'no_tls13'],
  [/^CA certificate '.*' uses an ECDSA P-256 key\b/i, 'ca_on_p256'],
  [/^certificate '.*' is weak: /i, 'weak_certificate'],
  [/^certificate '.*' key .* is below the .* transition floor$/i, 'key_below_transition_floor'],
  [/^not checked \(/i, 'not_checked'],
];

const TRAILING_STATUS = /\s*\[([^[\]]+)\]\s*$/;
// The injector names the endpoint first, an IPv6 host in brackets: `host:443: ...`, `[::1]:443: ...`.
const LEADING_PORT = /^(?:\[[^\]]+\]|[^\s:[\]]+):(\d{1,5}):/;

const portOf = (line: string): number | null => {
  const portText = LEADING_PORT.exec(line)?.[1];
  const port = portText === undefined ? null : Number(portText);
  return port !== null && port >= 1 && port <= 65_535 ? port : null;
};

export interface TlsPqcDefect {
  kind: MisconfigurationKind,
  port: number | null,
  /** The injector's own sentence, the endpoint first. */
  line: string,
}

/**
 * The defect a `tls-pqc` finding names, from its value and its OpenAEV finding type. Three shapes:
 * - an exposure, a `cve` finding whose value is one of the injector's exposure ids (no port: the
 *   endpoint is not part of the value);
 * - an older injector's `line [kind]`, the kind being one of its fixed statuses; a value whose
 *   bracket names none of them (the ready line) is not one of its defects;
 * - the current injector's `weakness` and `text` lines, `endpoint: sentence`, recognised from their
 *   fixed wording.
 * Any other value is not one of its defects.
 */
export const parseTlsPqcFindingValue = (value: string | null | undefined, findingType?: string | null): TlsPqcDefect | null => {
  const trimmed = value?.trim() ?? '';
  if (trimmed === '') {
    return null;
  }
  const exposureKind = findingType?.toLowerCase() === 'cve' ? KIND_BY_EXPOSURE_ID[trimmed.toUpperCase()] : undefined;
  if (exposureKind !== undefined) {
    return { kind: exposureKind, port: null, line: trimmed };
  }
  const status = TRAILING_STATUS.exec(trimmed);
  const statusKind = status ? KIND_BY_STATUS[status[1].trim().toLowerCase()] : undefined;
  if (status && statusKind !== undefined) {
    const line = trimmed.slice(0, status.index).trim();
    return { kind: statusKind, port: portOf(line), line };
  }
  // The ready line of an older injector carries a bracket that names no defect.
  if (status && /post-quantum ready/i.test(status[1])) {
    return null;
  }
  const endpoint = LEADING_PORT.exec(trimmed);
  const sentence = (endpoint === null ? trimmed : trimmed.slice(endpoint[0].length)).trim();
  const kind = KIND_BY_WORDING.find(([wording]) => wording.test(sentence))?.[1];
  return kind === undefined ? null : { kind, port: portOf(trimmed), line: trimmed };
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

const reportedAssetsOf = (run: TlsPqcInjectRun): Array<string> =>
  run.findings.flatMap((finding) => finding.finding_assets.map(({ asset_id: assetId }) => assetId));

const finishedAfter = (run: TlsPqcInjectRun, other: TlsPqcInjectRun): boolean =>
  run.finishedAt.getTime() > other.finishedAt.getTime()
  || (run.finishedAt.getTime() === other.finishedAt.getTime() && run.injectId > other.injectId);

/** The OpenAEV assets a run may have reached: its direct targets, the members its groups have now, and any asset it reported on. */
export const candidateAssetsOf = (run: TlsPqcInjectRun, groupMembers: ReadonlyMap<string, ReadonlyArray<string>>): Set<string> => new Set([
  ...run.targetAssetIds,
  ...run.targetAssetGroupIds.flatMap((groupId) => groupMembers.get(groupId) ?? []),
  ...reportedAssetsOf(run),
]);

/** Per asset group, the inject id of the run among `runs` that targeted it and finished last, the inject id settling a tie. */
export const latestRunPerAssetGroup = (runs: ReadonlyArray<TlsPqcInjectRun>): Map<string, string> => {
  const latest = new Map<string, TlsPqcInjectRun>();
  for (const run of runs) {
    for (const groupId of run.targetAssetGroupIds) {
      const current = latest.get(groupId);
      if (current === undefined || finishedAfter(run, current)) {
        latest.set(groupId, run);
      }
    }
  }
  return new Map([...latest].map(([groupId, run]) => [groupId, run.injectId]));
};

export interface CheckedAssetsContext {
  groupMembers: ReadonlyMap<string, ReadonlyArray<string>>,
  /** The assets the run left at least one trace on. */
  tracedAssetIds: ReadonlySet<string>,
  /** From `latestRunPerAssetGroup`. */
  latestRunByGroup: ReadonlyMap<string, string>,
}

/**
 * The OpenAEV assets one run checked, always counting those it reported on. An inject in error may
 * have checked nothing else. A run that left a trace on any asset checked the assets it left one on:
 * group members are read as they are today, and an asset that joined a group after the run has no
 * trace of it. A run with no trace at all is deduced from its targets, its group members counting
 * only when it is the group's latest run, since today's membership would credit an older run with
 * assets added after it.
 */
export const assetsCheckedBy = (run: TlsPqcInjectRun, context: CheckedAssetsContext): Set<string> => {
  const reported = reportedAssetsOf(run);
  if (run.failed) {
    return new Set(reported);
  }
  if (context.tracedAssetIds.size > 0) {
    return new Set([...context.tracedAssetIds, ...reported]);
  }
  return new Set([
    ...run.targetAssetIds,
    ...run.targetAssetGroupIds
      .filter((groupId) => context.latestRunByGroup.get(groupId) === run.injectId)
      .flatMap((groupId) => context.groupMembers.get(groupId) ?? []),
    ...reported,
  ]);
};

/**
 * The latest finished `tls-pqc` run of each OpenAEV asset among `runs`, by finish date, the inject id
 * settling a tie, `checkedByInject` holding the assets each run checked. A target with no asset (a
 * manual one) names no asset, so it is in no entry.
 */
export const latestTlsPqcRunPerAsset = (
  runs: ReadonlyArray<TlsPqcInjectRun>,
  checkedByInject: ReadonlyMap<string, ReadonlySet<string>>,
): Map<string, TlsPqcInjectRun> => {
  const latest = new Map<string, TlsPqcInjectRun>();
  for (const run of runs) {
    for (const assetId of checkedByInject.get(run.injectId) ?? []) {
      const current = latest.get(assetId);
      if (current === undefined || finishedAfter(run, current)) {
        latest.set(assetId, run);
      }
    }
  }
  return latest;
};

/** `ExecutionTraceOutput`, as `GET /injects/execution-traces` serves it for one inject and one target. */
export const openaevExecutionTraceSchema = z.looseObject({
  execution_status: z.string().nullable().optional(),
  execution_message: z.string().nullable().optional(),
  execution_action: z.string().nullable().optional(),
  execution_time: z.string().nullable().optional(),
});
export type OpenaevExecutionTrace = z.infer<typeof openaevExecutionTraceSchema>;

// `SUCCESS` is what OpenAEV called an executed trace before it renamed the status.
const EXECUTED_TRACE_STATUSES = new Set(['EXECUTED', 'SUCCESS']);
// The injector's warning covers every defect, so it says the asset was checked, never that it failed.
const WARNING_TRACE_STATUS = 'WARNING';
const INFO_TRACE_STATUS = 'INFO';
// The warning the injector sends on an asset it found no target value for, never checked:
// `<asset>: not scanned, <reason> (target property <property>)`. A tested asset's trace never says it.
const SKIPPED_TRACE_MESSAGE = /: not scanned, /;

// The check could not see the key exchange on a port: the asset reads as untested unless a rule counts the kind.
const KEY_EXCHANGE_UNSEEN: ReadonlySet<MisconfigurationKind> = new Set(['handshake_failed', 'not_checked']);

const traceStatus = (trace: OpenaevExecutionTrace): string => trace.execution_status?.toUpperCase() ?? '';

const isSkippedTrace = (trace: OpenaevExecutionTrace): boolean =>
  traceStatus(trace) === WARNING_TRACE_STATUS && SKIPPED_TRACE_MESSAGE.test(trace.execution_message ?? '');

const isCheckedTrace = (trace: OpenaevExecutionTrace): boolean => {
  const status = traceStatus(trace);
  return !isSkippedTrace(trace) && (status === WARNING_TRACE_STATUS || EXECUTED_TRACE_STATUSES.has(status));
};

/** A trace saying the check did not test the asset: a skipped target, an error, an agent missing. */
const isUntestedTrace = (trace: OpenaevExecutionTrace): boolean => {
  const status = traceStatus(trace);
  return isSkippedTrace(trace) || !(status === WARNING_TRACE_STATUS || status === INFO_TRACE_STATUS || EXECUTED_TRACE_STATUSES.has(status));
};

/**
 * Whether a run tested an asset it reached, the one rule its readers share: not when a trace says the
 * asset was not tested and the run reported nothing on it. Such a run leaves the asset's findings as
 * they were and gives it a skipped verdict, which no coverage counts, so the asset's last tested
 * result keeps standing.
 */
export const tlsPqcRunTestedAsset = (run: TlsPqcInjectRun, openaevAssetId: string, traces: ReadonlyArray<OpenaevExecutionTrace>): boolean =>
  !traces.some(isUntestedTrace) || reportedAssetsOf(run).includes(openaevAssetId);

/** The kind of each defect the run reported on one OpenAEV asset, a kind found on two ports twice. */
export const tlsPqcDefectKindsOf = (run: TlsPqcInjectRun, openaevAssetId: string): Array<MisconfigurationKind> => run.findings
  .filter((finding) => finding.finding_assets.some(({ asset_id: assetId }) => assetId === openaevAssetId))
  .flatMap((finding) => parseTlsPqcFindingValue(finding.finding_value, finding.finding_type)?.kind ?? []);

/** The injector's own "passed" line, the only finding value that is neither a defect nor unknown. */
const READY_LINE = /post-quantum ready/i;

/** The value of a finding that is not one of the check's defects and not its ready line, null for any other. */
const unrecognisedValueOf = (finding: OpenaevInjectFinding): string | null => {
  const value = finding.finding_value?.trim() ?? '';
  const known = value === '' || READY_LINE.test(value) || parseTlsPqcFindingValue(value, finding.finding_type) !== null;
  return known ? null : value;
};

/**
 * The values of the findings a run reported on one asset that are not one of the check's defects
 * and not its ready line: wording this reader does not know, which must never read as passed.
 */
export const unrecognisedTlsPqcFindingsOf = (run: TlsPqcInjectRun, openaevAssetId: string): Array<string> => run.findings
  .filter((finding) => finding.finding_assets.some(({ asset_id: assetId }) => assetId === openaevAssetId))
  .flatMap((finding) => unrecognisedValueOf(finding) ?? []);

export interface TlsPqcAssetVerdict {
  verdict: CheckVerdict,
  source: CheckVerdictSource,
}

/**
 * The verdict of the measured layer for one run on one OpenAEV asset it reached, `traces` being the
 * run's traces on that asset and `countedKinds` the kinds the misconfiguration rules count against
 * the layer. Failed when the run reports a counted kind on the asset on any port, whatever its
 * traces. Otherwise skipped when a trace says the asset was not tested, or when the run reports a
 * port of it not checked or whose handshake failed: the check did not see that port's key exchange,
 * which never reads protected, and likewise when a finding on the asset has wording this reader does not
 * recognise: the verdict fails closed. Passed otherwise: a kind no rule counts against the layer leaves the
 * verdict alone.
 *
 * The source is the trace when the check left one on the asset, the deduction from the run's
 * targets and findings otherwise.
 */
export const tlsPqcVerdictOf = (
  run: TlsPqcInjectRun,
  openaevAssetId: string,
  traces: ReadonlyArray<OpenaevExecutionTrace>,
  countedKinds: ReadonlySet<MisconfigurationKind>,
): TlsPqcAssetVerdict => {
  if (!tlsPqcRunTestedAsset(run, openaevAssetId, traces)) {
    return { verdict: 'skipped', source: 'trace' };
  }
  const kinds = tlsPqcDefectKindsOf(run, openaevAssetId);
  // The injector's warning says a defect was found: with none reported, it is a skip whose wording this reader does not know.
  const unexplainedWarning = kinds.length === 0 && traces.some((trace) => traceStatus(trace) === WARNING_TRACE_STATUS);
  const untested = traces.some(isUntestedTrace) || unexplainedWarning;
  const source = untested || traces.some(isCheckedTrace) ? 'trace' : 'deduction';
  if (kinds.some((kind) => countedKinds.has(kind))) {
    return { verdict: 'failed', source };
  }
  if (untested || kinds.some((kind) => KEY_EXCHANGE_UNSEEN.has(kind)) || unrecognisedTlsPqcFindingsOf(run, openaevAssetId).length > 0) {
    return { verdict: 'skipped', source };
  }
  return { verdict: 'passed', source };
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
 * of one kind on one port, such as two legacy protocols, are one defect to fix. The findings whose
 * value this reader does not recognise make one more row, holding their lines; the ready line and an
 * empty value make none.
 */
const byCodeUnits = (a: string, b: string): number => Number(a > b) - Number(a < b);

export const buildTlsPqcEvidenceRows = (params: {
  run: TlsPqcInjectRun,
  openaevAssetId: string,
  supportingAssetId: string,
  connectorId: string,
}): Array<MisconfigurationEvidenceRow> => {
  const { run, openaevAssetId, supportingAssetId, connectorId } = params;
  const rows = new Map<string, MisconfigurationEvidenceRow>();
  const toRow = (kind: MisconfigurationKind, port: number | null, findingId: string, reason: string): MisconfigurationEvidenceRow => ({
    id: uuidv7(),
    supportingAssetId,
    cveId: null,
    mitreTechniqueId: null,
    expectationType: null,
    misconfigurationCheck: 'tls-pqc',
    misconfigurationKind: kind,
    misconfigurationPort: port,
    isExposed: true,
    securityPlatformType: null,
    evaluatedAt: run.finishedAt,
    sourceScenarioId: null,
    sourceScenarioName: null,
    sourceSimulationId: run.simulationId,
    sourceInjectId: run.injectId,
    connectorId,
    // OpenAEV keeps one finding per value and asset across injects: two legacy protocols on one
    // port are two of its findings, one defect here.
    sourceFindingId: `${openaevAssetId}:tls-pqc:${kind}:${port ?? ''}`,
    externalReference: findingId,
    scope: tlsPqcScope(openaevAssetId),
    reason,
  });
  const unrecognised: Array<{ findingId: string, value: string }> = [];
  for (const finding of run.findings) {
    if (!finding.finding_assets.some(({ asset_id: assetId }) => assetId === openaevAssetId)) {
      continue;
    }
    const defect = parseTlsPqcFindingValue(finding.finding_value, finding.finding_type);
    if (defect === null) {
      const value = unrecognisedValueOf(finding);
      if (value !== null) {
        unrecognised.push({ findingId: finding.finding_id, value });
      }
      continue;
    }
    const key = `${defect.kind}:${defect.port ?? ''}`;
    if (!rows.has(key)) {
      rows.set(key, toRow(defect.kind, defect.port, finding.finding_id, defect.line));
    }
  }
  // OpenAEV lists findings in no stable order: the smallest line names the row, so identical lines keep one reference.
  const [first] = unrecognised.toSorted((a, b) => byCodeUnits(a.value, b.value) || byCodeUnits(a.findingId, b.findingId));
  if (first === undefined) {
    return [...rows.values()];
  }
  const lines = [...new Set(unrecognised.map(({ value }) => value))].sort();
  return [...rows.values(), toRow(UNRECOGNISED_LINE_KIND, null, first.findingId, lines.join('\n'))];
};

/**
 * Every wording of the current injector this reader recognises, named: a release of the injector
 * that drops one leaves what it reports unread. `afterEndpoint` marks a sentence the injector writes
 * after the endpoint it names first, `{endpoint}: sentence`.
 */
export const TLS_PQC_RECOGNISED_WORDINGS: ReadonlyArray<{ name: string, pattern: RegExp, afterEndpoint: boolean }> = [
  ...KIND_BY_WORDING.map(([pattern, kind]) => ({ name: `${kind} finding`, pattern, afterEndpoint: true })),
  ...Object.entries(KIND_BY_EXPOSURE_ID).map(([id, kind]) => ({ name: `${kind} exposure id`, pattern: new RegExp(`^${id}$`, 'i'), afterEndpoint: false })),
  { name: 'ready line', pattern: READY_LINE, afterEndpoint: true },
  { name: 'skipped target trace', pattern: SKIPPED_TRACE_MESSAGE, afterEndpoint: false },
];
