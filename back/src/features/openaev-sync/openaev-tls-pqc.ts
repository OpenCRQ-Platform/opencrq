import { z } from 'zod';
import type { MisconfigurationKind, ObservationMessage } from '@app/module';
import {
  isTlsPqcCheckKind,
  OBSERVATION_MESSAGE_VERSION,
  portMetadata,
  TESTED_MISCONFIGURATION_CHECK,
  TLS_PQC_CHECK_CODES,
  TLS_PQC_CHECK_KINDS,
  TLS_PQC_CHECK_NAMES,
  TLS_PQC_INJECTOR_TYPE,
  tlsPqcCheckEffects,
  UNRECOGNISED_LINE_KIND,
  UNRECOGNISED_LINE_NAME,
} from '@app/module';

/** The statuses of an inject that has not run to its end. */
const UNFINISHED_STATUSES = new Set(['DRAFT', 'QUEUING', 'EXECUTING', 'PENDING']);

/** `GET /injects/{id}`, the parts a `tls-pqc` reading needs: its contract's injector, its status and its targets. */
export const openaevInjectDetailSchema = z.looseObject({
  inject_id: z.string(),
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
  inject_injector_contract: z.looseObject({
    injector_contract_id: z.string().nullable().optional(),
  }).nullable().optional(),
});
export type OpenaevInjectResult = z.infer<typeof openaevInjectResultSchema>;

export const openaevSimulationSchema = z.looseObject({
  exercise_id: z.string(),
  exercise_name: z.string().nullable().optional(),
  exercise_updated_at: z.string().nullable().optional(),
});

/**
 * A finding as `POST /findings/injects/{id}/search` serves it: `finding_asset`, null on no asset,
 * since OpenAEV's findings rework; `finding_assets` on an older OpenAEV, deprecated since.
 */
export const openaevInjectFindingSchema = z.looseObject({
  finding_id: z.string(),
  finding_type: z.string().nullable().optional(),
  finding_value: z.string().nullable().optional(),
  finding_asset: z.looseObject({ asset_id: z.string() }).nullable().optional(),
  finding_assets: z.array(z.looseObject({ asset_id: z.string() })).nullable().optional(),
});
export type OpenaevInjectFinding = z.infer<typeof openaevInjectFindingSchema>;

/** The OpenAEV assets a finding is on: its `finding_asset`, or its `finding_assets` when the OpenAEV serves no `finding_asset`. */
export const findingAssetIdsOf = (finding: OpenaevInjectFinding): Array<string> => {
  if (finding.finding_asset !== undefined) {
    return finding.finding_asset === null ? [] : [finding.finding_asset.asset_id];
  }
  return (finding.finding_assets ?? []).map(({ asset_id: assetId }) => assetId);
};

const isOnAsset = (finding: OpenaevInjectFinding, openaevAssetId: string): boolean => findingAssetIdsOf(finding).includes(openaevAssetId);

/** One endpoint of the injector's structured report, what proves a port was tested. */
export interface TlsPqcEndpoint {
  openaevAssetId: string | null,
  port: number,
  reachable: boolean,
  hybridKeyExchange: boolean,
  acceptedVersions: ReadonlyArray<string>,
}

const reportEndpointSchema = z.looseObject({
  asset_id: z.string().nullable().optional(),
  port: z.number().int().min(1).max(65_535),
  reachable: z.boolean(),
  hybrid_pqc: z.boolean().nullable().optional(),
  negotiated_group: z.string().nullable().optional(),
  accepted_versions: z.array(z.string()).nullable().optional(),
});

const reportSchema = z.looseObject({ endpoints: z.array(z.unknown()) });

/** `GET /injects/status-all-traces`, every trace of an inject with the structured output a recent OpenAEV exposes. */
export const openaevInjectStatusSchema = z.looseObject({
  status_main_traces: z.array(z.looseObject({
    execution_time: z.string().nullable().optional(),
    execution_structured_output: z.unknown().optional(),
  })).nullable().optional(),
});
export type OpenaevInjectStatus = z.infer<typeof openaevInjectStatusSchema>;

const HYBRID_GROUP = /MLKEM/i;

const toEndpoint = (raw: unknown): TlsPqcEndpoint | null => {
  const parsed = reportEndpointSchema.safeParse(raw);
  if (!parsed.success) {
    return null;
  }
  const endpoint = parsed.data;
  return {
    openaevAssetId: endpoint.asset_id ?? null,
    port: endpoint.port,
    reachable: endpoint.reachable,
    hybridKeyExchange: endpoint.hybrid_pqc ?? HYBRID_GROUP.test(endpoint.negotiated_group ?? ''),
    acceptedVersions: endpoint.accepted_versions ?? [],
  };
};

const parseReport = (actionOutput: unknown): Array<TlsPqcEndpoint> | null => {
  let value = actionOutput;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  const report = reportSchema.safeParse(value);
  return report.success ? report.data.endpoints.flatMap((endpoint) => toEndpoint(endpoint) ?? []) : null;
};

/**
 * The endpoints the injector reports in the `action_output` of the newest trace carrying one, null
 * when no trace carries a structured output: an OpenAEV that does not expose them, whose run proves
 * no port was tested.
 */
export const tlsPqcEndpointsOf = (status: OpenaevInjectStatus): Array<TlsPqcEndpoint> | null => {
  let newest: { at: string, endpoints: Array<TlsPqcEndpoint> } | null = null;
  for (const trace of status.status_main_traces ?? []) {
    const output = trace.execution_structured_output;
    if (output === null || typeof output !== 'object' || !('action_output' in output)) {
      continue;
    }
    const endpoints = parseReport(output.action_output);
    const at = trace.execution_time ?? '';
    if (endpoints !== null && (newest === null || at >= newest.at)) {
      newest = { at, endpoints };
    }
  }
  return newest?.endpoints ?? null;
};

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
  simulationName: string | null,
  finishedAt: Date,
  /** An inject in error may have checked nothing: only the assets it reported a finding on were checked. */
  failed: boolean,
  targetAssetIds: ReadonlyArray<string>,
  targetAssetGroupIds: ReadonlyArray<string>,
  findings: ReadonlyArray<OpenaevInjectFinding>,
  /** The endpoints its structured report names, null when OpenAEV exposed none. */
  endpoints: ReadonlyArray<TlsPqcEndpoint> | null,
}

/** The run of a `tls-pqc` inject that went to its end, or null for any other inject or one not finished. */
export const toTlsPqcInjectRun = (
  inject: OpenaevInjectDetail,
  findings: ReadonlyArray<OpenaevInjectFinding>,
  endpoints: ReadonlyArray<TlsPqcEndpoint> | null = null,
  simulationName: string | null = null,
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
    simulationName,
    finishedAt,
    failed: status === 'ERROR',
    targetAssetIds: inject.inject_assets ?? [],
    targetAssetGroupIds: inject.inject_asset_groups ?? [],
    findings,
    endpoints,
  };
};

const reportedAssetsOf = (run: TlsPqcInjectRun): Array<string> => run.findings.flatMap(findingAssetIdsOf);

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

const traceStatus = (trace: OpenaevExecutionTrace): string => trace.execution_status?.toUpperCase() ?? '';

const isSkippedTrace = (trace: OpenaevExecutionTrace): boolean =>
  traceStatus(trace) === WARNING_TRACE_STATUS && SKIPPED_TRACE_MESSAGE.test(trace.execution_message ?? '');

/** A trace saying the check did not test the asset: a skipped target, an error, an agent missing. */
const isUntestedTrace = (trace: OpenaevExecutionTrace): boolean => {
  const status = traceStatus(trace);
  return isSkippedTrace(trace) || !(status === WARNING_TRACE_STATUS || status === INFO_TRACE_STATUS || EXECUTED_TRACE_STATUSES.has(status));
};

/**
 * Whether a run tested an asset it reached, the one rule its readers share: not when a trace says the
 * asset was not tested and the run reported nothing on it. Such a run leaves the asset's findings as
 * they were, so its last tested result keeps standing.
 */
export const tlsPqcRunTestedAsset = (run: TlsPqcInjectRun, openaevAssetId: string, traces: ReadonlyArray<OpenaevExecutionTrace>): boolean =>
  !traces.some(isUntestedTrace) || reportedAssetsOf(run).includes(openaevAssetId);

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
  .filter((finding) => isOnAsset(finding, openaevAssetId))
  .flatMap((finding) => unrecognisedValueOf(finding) ?? []);

/**
 * The scope a `tls-pqc` source is reported and enumerated under: the OpenAEV asset, since two folded
 * onto one OpenCRQ asset are checked apart, and the port, since a run that did not reach a port says
 * nothing of its checks. A finding naming no port is under the asset alone.
 */
export const tlsPqcScope = (openaevAssetId: string, port: number | null = null): string =>
  (port === null ? `tls-pqc:${openaevAssetId}` : `tls-pqc:${openaevAssetId}:${port}`);

/** The asset scope a `tls-pqc` scope belongs to, its port left out. */
export const tlsPqcAssetScopeOf = (scope: string): string => scope.split(':').slice(0, 2).join(':');

const byCodeUnits = (a: string, b: string): number => Number(a > b) - Number(a < b);

// The injector lists TLS 1.0 and 1.1 as `TLSv1.0` and `TLSv1.1` and probes no SSL, which a report would list as `SSLv2` or `SSLv3`.
const LEGACY_VERSION = /^(?:TLSv1(?:\.[01])?|SSLv[23])$/i;

// A failed handshake and a port not checked say the test did not see the port: no check of it moves.
const NOT_A_CHECK: ReadonlySet<MisconfigurationKind> = new Set(['handshake_failed', 'not_checked']);

/** The ports a run reports a failed handshake or no check on, for one OpenAEV asset: whatever its report says, it did not see them. */
const unseenPortsOf = (run: TlsPqcInjectRun, openaevAssetId: string): Set<number> => new Set(run.findings
  .filter((finding) => isOnAsset(finding, openaevAssetId))
  .flatMap((finding) => {
    const defect = parseTlsPqcFindingValue(finding.finding_value, finding.finding_type);
    return defect !== null && NOT_A_CHECK.has(defect.kind) && defect.port !== null ? [defect.port] : [];
  }));

/**
 * The ports the run tested on one OpenAEV asset: those its report names reached, but a port the run
 * also reports a failed handshake or no check on; null when the run exposes no report.
 */
export const testedPortsOf = (run: TlsPqcInjectRun, openaevAssetId: string): Map<number, TlsPqcEndpoint> | null => {
  if (run.endpoints === null) {
    return null;
  }
  const unseen = unseenPortsOf(run, openaevAssetId);
  return new Map(run.endpoints
    .filter((endpoint) => endpoint.openaevAssetId === openaevAssetId && endpoint.reachable && !unseen.has(endpoint.port))
    .map((endpoint) => [endpoint.port, endpoint]));
};

/**
 * The ports an exposure the injector names without its endpoint is on, read from the report: a
 * classical key exchange where none was hybrid, a legacy protocol where one was accepted. None when
 * the report places it nowhere, so it stays a finding with no port.
 */
const exposurePortsOf = (kind: MisconfigurationKind, tested: ReadonlyMap<number, TlsPqcEndpoint>): Array<number> => [...tested.values()]
  .filter((endpoint) => (kind === 'no_hybrid_key_exchange'
    ? !endpoint.hybridKeyExchange
    : kind === 'legacy_protocol' && endpoint.acceptedVersions.some((version) => LEGACY_VERSION.test(version))))
  .map((endpoint) => endpoint.port)
  .sort((a, b) => a - b);

/**
 * The message of one check of a run on one port: an expectation of the check's code, failed when the
 * run reports its defect and declaring what it touches, or the misconfiguration holding the lines the
 * reader does not recognise, which touches nothing.
 */
const tlsPqcCheckMessage = (
  run: TlsPqcInjectRun,
  openaevAssetId: string,
  supportingAssetId: string,
  kind: MisconfigurationKind,
  port: number | null,
  exposure: { findingId: string, reason: string } | null,
): ObservationMessage => {
  const base = {
    version: OBSERVATION_MESSAGE_VERSION,
    // OpenCRQ's own identity of the check, stable across runs whatever ids OpenAEV hands out.
    id: `${openaevAssetId}:tls-pqc:${kind}:${port ?? ''}`,
    observedAt: run.finishedAt,
    asset: { assetId: supportingAssetId },
    subSource: TESTED_MISCONFIGURATION_CHECK,
    status: 'open' as const,
    scope: tlsPqcScope(openaevAssetId, port),
    ...(port === null ? {} : { metadata: [portMetadata(port)] }),
    provenance: { run: run.simulationId, runName: run.simulationName, inject: run.injectId, link: exposure?.findingId ?? null },
    evidence: exposure?.reason ?? null,
  };
  if (isTlsPqcCheckKind(kind)) {
    return {
      ...base,
      kind: 'compliance_check',
      subject: { code: TLS_PQC_CHECK_CODES[kind], name: TLS_PQC_CHECK_NAMES[kind] },
      result: exposure === null ? 'pass' : 'fail',
      // The finding's history line is worded from it: without one, a pass names no run.
      evidence: exposure?.reason ?? (port === null ? TLS_PQC_CHECK_NAMES[kind] : `${TLS_PQC_CHECK_NAMES[kind]} on port ${port}`),
      effects: tlsPqcCheckEffects(kind),
    };
  }
  return { ...base, kind: 'misconfiguration', subject: kind === UNRECOGNISED_LINE_KIND ? { code: UNRECOGNISED_LINE_KIND, name: UNRECOGNISED_LINE_NAME } : {} };
};

/**
 * The messages one run sends on one OpenAEV asset, one per check and port.
 *
 * A defect it reports fails its check on its port; two findings of one kind on one port, such as
 * two legacy protocols, are one. On each port its report proves it tested, every check it did not
 * fail passes, except the transition floor of a port whose certificate it reported weak, which the
 * injector then does not check. A run with no report, or one reporting a line this reader does not
 * recognise, passes nothing. The unrecognised lines make one more message, holding them; the ready
 * line, an empty value, a failed handshake and a port not checked make none.
 */
export const buildTlsPqcMessages = (params: {
  run: TlsPqcInjectRun,
  openaevAssetId: string,
  supportingAssetId: string,
}): Array<ObservationMessage> => {
  const { run, openaevAssetId, supportingAssetId } = params;
  const messages = new Map<string, ObservationMessage>();
  const toMessage = (kind: MisconfigurationKind, port: number | null, exposure: { findingId: string, reason: string } | null) =>
    tlsPqcCheckMessage(run, openaevAssetId, supportingAssetId, kind, port, exposure);
  const tested = testedPortsOf(run, openaevAssetId);
  const unrecognised: Array<{ findingId: string, value: string }> = [];
  for (const finding of run.findings) {
    if (!isOnAsset(finding, openaevAssetId)) {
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
    if (NOT_A_CHECK.has(defect.kind)) {
      continue;
    }
    const placed = defect.port === null && tested !== null ? exposurePortsOf(defect.kind, tested) : [];
    for (const port of placed.length > 0 ? placed : [defect.port]) {
      const key = `${defect.kind}:${port ?? ''}`;
      if (!messages.has(key)) {
        messages.set(key, toMessage(defect.kind, port, { findingId: finding.finding_id, reason: defect.line }));
      }
    }
  }
  if (tested !== null && unrecognised.length === 0) {
    for (const port of [...tested.keys()].sort((a, b) => a - b)) {
      for (const kind of TLS_PQC_CHECK_KINDS) {
        const floorNotChecked = kind === 'key_below_transition_floor' && messages.has(`weak_certificate:${port}`);
        if (!messages.has(`${kind}:${port}`) && !floorNotChecked) {
          messages.set(`${kind}:${port}`, toMessage(kind, port, null));
        }
      }
    }
  }
  // OpenAEV lists findings in no stable order: the smallest line names the row, so identical lines keep one reference.
  const [first] = unrecognised.toSorted((a, b) => byCodeUnits(a.value, b.value) || byCodeUnits(a.findingId, b.findingId));
  if (first === undefined) {
    return [...messages.values()];
  }
  const lines = [...new Set(unrecognised.map(({ value }) => value))].sort();
  return [...messages.values(), toMessage(UNRECOGNISED_LINE_KIND, null, { findingId: first.findingId, reason: lines.join('\n') })];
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
