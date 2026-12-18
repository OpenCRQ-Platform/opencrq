import type { CheckRunInput, ObservationAnswer, ObservationMessage, TlsPqcReadingState } from '@app/module';
import { tallyUnapplied, TLS_PQC_INJECTOR_TYPE } from '@app/module';
import type { OpenaevLinker } from './openaev-mapping-utils';
import type { OpenaevExecutionTrace, TlsPqcInjectRun } from './openaev-tls-pqc';
import type { OpenaevTlsPqcClient } from './openaev-tls-pqc-client';
import { mapWithConcurrency } from '../../utils';
import { createLogger } from '../../utils/logger';
import { OpenaevNotFoundError } from './openaev-api-client';
import {
  assetsCheckedBy,
  buildTlsPqcMessages,
  candidateAssetsOf,
  latestRunPerAssetGroup,
  latestTlsPqcRunPerAsset,
  testedPortsOf,
  tlsPqcAssetScopeOf,
  tlsPqcEndpointsOf,
  tlsPqcRunTestedAsset,
  tlsPqcScope,
  toTlsPqcInjectRun,
  unrecognisedTlsPqcFindingsOf,
} from './openaev-tls-pqc';

const { logFromError, logTrace, logWarn } = createLogger({ feature: 'openaev-sync' });

/** How far back a first reading, or one after a long outage, looks for finished checks. */
const LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_PAGES = 1_000;
const FETCH_CONCURRENCY = 8;
const RETIREMENT_REASON = 'No longer reported by the latest OpenAEV tls-pqc check';
const MAX_LEFT_OUT_RUNS = 300;
const INVENTORY_RETRY_MS = 24 * 60 * 60 * 1000;

/** The service methods the phase calls, as plain functions so a test can hand them over as `vi.fn()`. */
export interface TlsPqcPhaseServices {
  openaevConnector: {
    getTlsPqcState: (connectorId: string, openaevTenantId: string) => Promise<TlsPqcReadingState | null>,
    saveTlsPqcState: (input: { connectorId: string, openaevTenantId: string } & TlsPqcReadingState) => Promise<void>,
    recordCheckRuns: (input: { connectorId: string, runs: Array<CheckRunInput> }) => Promise<void>,
  },
  supportingAssets: {
    applyObservations: (connectorId: string, messages: ReadonlyArray<ObservationMessage>) => Promise<ReadonlyArray<{ answer: ObservationAnswer }>>,
    applyStatement: (params: { connectorId: string, pairs: Array<{ supportingAssetId: string, scope: string }>, asOf: Date, reason: string }) => Promise<unknown>,
    findMisconfigurationObservedAtByScope: (connectorId: string, scopes: ReadonlyArray<string>) => Promise<Map<string, Date>>,
  },
}

/**
 * Walks a search sorted newest first, handing over each item changed after `since` and stopping at
 * the first one that is not. An item with no date is never older than `since`.
 */
const walkSince = async <T>(
  fetchPage: (page: number) => Promise<{ content: Array<T>, last: boolean }>,
  updatedAtOf: (item: T) => string | null | undefined,
  since: Date,
  signal: AbortSignal,
): Promise<Array<T>> => {
  const items: Array<T> = [];
  for (let page = 0; page < MAX_PAGES && !signal.aborted; page++) {
    const result = await fetchPage(page);
    for (const item of result.content) {
      const updatedAt = updatedAtOf(item);
      if (updatedAt && new Date(updatedAt) <= since) {
        return items;
      }
      items.push(item);
    }
    if (result.last || result.content.length === 0) {
      return items;
    }
  }
  return items;
};

const readAll = async <T>(fetchPage: (page: number) => Promise<{ content: Array<T>, last: boolean }>, signal: AbortSignal): Promise<Array<T>> => {
  const items: Array<T> = [];
  for (let page = 0; page < MAX_PAGES && !signal.aborted; page++) {
    const result = await fetchPage(page);
    items.push(...result.content);
    if (result.last || result.content.length === 0) {
      break;
    }
  }
  return items;
};

/** One finished `tls-pqc` run read by id; null for an inject deleted since, or that is no finished check. */
const readTlsPqcRun = async (
  client: OpenaevTlsPqcClient,
  openaevTenantId: string,
  injectId: string,
  simulationNameOf: (simulationId: string) => Promise<string | null>,
  signal: AbortSignal,
): Promise<TlsPqcInjectRun | null> => {
  try {
    const inject = await client.getInject(openaevTenantId, injectId);
    if (toTlsPqcInjectRun(inject, []) === null) {
      return null;
    }
    const findings = await readAll((page) => client.searchInjectFindings(openaevTenantId, injectId, page), signal);
    const endpoints = tlsPqcEndpointsOf(await client.getInjectStatusAllTraces(openaevTenantId, injectId));
    const simulationName = inject.inject_exercise ? await simulationNameOf(inject.inject_exercise) : null;
    return toTlsPqcInjectRun(inject, findings, endpoints, simulationName);
  } catch (err) {
    if (!(err instanceof OpenaevNotFoundError)) {
      throw err;
    }
    return null;
  }
};

/**
 * The finished `tls-pqc` runs of one OpenAEV tenant changed since `since`, each with its findings
 * and the endpoints its structured report names: the atomic testings, then the injects of the
 * simulations that finished. An inject is recognised by its contract's injector, read once however
 * many listings name it, and one deleted between the listing and its read is left out.
 */
export const readFinishedTlsPqcRuns = async (params: {
  client: OpenaevTlsPqcClient,
  openaevTenantId: string,
  since: Date,
  signal: AbortSignal,
}): Promise<Array<TlsPqcInjectRun>> => {
  const { client, openaevTenantId, since, signal } = params;
  const candidateIds = new Set<string>();
  const atomicTestings = await walkSince((page) => client.searchAtomicTestings(openaevTenantId, page), (inject) => inject.inject_updated_at, since, signal);
  for (const inject of atomicTestings) {
    if (inject.inject_type === TLS_PQC_INJECTOR_TYPE) {
      candidateIds.add(inject.inject_id);
    }
  }
  const simulations = await walkSince((page) => client.searchFinishedSimulations(openaevTenantId, page), (simulation) => simulation.exercise_updated_at, since, signal);
  const simulationNames = new Map(simulations.map((simulation) => [simulation.exercise_id, simulation.exercise_name ?? null]));
  await mapWithConcurrency(simulations, FETCH_CONCURRENCY, async ({ exercise_id: simulationId }) => {
    for (const inject of await readAll((page) => client.searchSimulationInjects(openaevTenantId, simulationId, page), signal)) {
      if (inject.inject_type === TLS_PQC_INJECTOR_TYPE) {
        candidateIds.add(inject.inject_id);
      }
    }
  }, signal);

  const runs: Array<TlsPqcInjectRun> = [];
  const simulationNameOf = (simulationId: string) => Promise.resolve(simulationNames.get(simulationId) ?? null);
  await mapWithConcurrency([...candidateIds], FETCH_CONCURRENCY, async (injectId) => {
    const run = await readTlsPqcRun(client, openaevTenantId, injectId, simulationNameOf, signal);
    if (run !== null) {
      runs.push(run);
    }
  }, signal);
  logTrace('OpenAEV tls-pqc runs read', { openaevTenantId, atomicTestings: atomicTestings.length, simulations: simulations.length, runs: runs.length });
  return runs;
};

/** The runs left out by an earlier reading, read again by id, with their simulation's name; a run gone since is not returned. */
const readLeftOutTlsPqcRuns = async (client: OpenaevTlsPqcClient, openaevTenantId: string, injectIds: ReadonlyArray<string>, signal: AbortSignal): Promise<Array<TlsPqcInjectRun>> => {
  const names = new Map<string, Promise<string | null>>();
  const simulationNameOf = (simulationId: string) => {
    const name = names.get(simulationId) ?? client.getSimulation(openaevTenantId, simulationId)
      .then((simulation) => simulation.exercise_name ?? null)
      .catch((err: unknown) => {
        if (err instanceof OpenaevNotFoundError) {
          return null;
        }
        throw err;
      });
    names.set(simulationId, name);
    return name;
  };
  const runs: Array<TlsPqcInjectRun> = [];
  await mapWithConcurrency(injectIds, FETCH_CONCURRENCY, async (injectId) => {
    const run = await readTlsPqcRun(client, openaevTenantId, injectId, simulationNameOf, signal);
    if (run !== null) {
      runs.push(run);
    }
  }, signal);
  return runs;
};

/** The members of every asset group of the tenant, static and dynamic, as OpenAEV resolves them now. */
export const readAssetGroupMembers = async (client: Pick<OpenaevTlsPqcClient, 'listAssetGroups'>, openaevTenantId: string): Promise<Map<string, Array<string>>> =>
  new Map((await client.listAssetGroups(openaevTenantId)).map((group) => [
    group.asset_group_id,
    [...new Set([...(group.asset_group_assets ?? []), ...(group.asset_group_dynamic_assets ?? [])])],
  ]));

type TracesByAsset = ReadonlyMap<string, ReadonlyArray<OpenaevExecutionTrace>>;

/**
 * The traces of every run on every known asset it may have reached, by inject id, one read per
 * (run, asset). A run deleted since it was read has none, leaving only what its findings tell.
 */
const readTlsPqcTraces = async (params: {
  client: Pick<OpenaevTlsPqcClient, 'getAssetExecutionTraces'>,
  openaevTenantId: string,
  runs: ReadonlyArray<TlsPqcInjectRun>,
  groupMembers: ReadonlyMap<string, ReadonlyArray<string>>,
  assetIdMap: ReadonlyMap<string, string>,
  signal: AbortSignal,
}): Promise<Map<string, TracesByAsset>> => {
  const { client, openaevTenantId, runs, groupMembers, assetIdMap, signal } = params;
  const tracesByInject = new Map(runs.map((run) => [run.injectId, new Map<string, Array<OpenaevExecutionTrace>>()]));
  const pairs = runs.flatMap((run) => [...candidateAssetsOf(run, groupMembers)]
    .filter((openaevAssetId) => assetIdMap.has(openaevAssetId))
    .map((openaevAssetId) => ({ run, openaevAssetId })));
  await mapWithConcurrency(pairs, FETCH_CONCURRENCY, async ({ run, openaevAssetId }) => {
    try {
      const traces = await client.getAssetExecutionTraces(openaevTenantId, run.injectId, openaevAssetId);
      tracesByInject.get(run.injectId)?.set(openaevAssetId, traces);
    } catch (err) {
      if (!(err instanceof OpenaevNotFoundError)) {
        throw err;
      }
    }
  }, signal);
  return tracesByInject;
};

/** The assets each run checked, by inject id. */
const checkedAssetsByInject = (
  runs: ReadonlyArray<TlsPqcInjectRun>,
  groupMembers: ReadonlyMap<string, ReadonlyArray<string>>,
  tracesByInject: ReadonlyMap<string, TracesByAsset>,
): Map<string, Set<string>> => {
  const latestRunByGroup = latestRunPerAssetGroup(runs);
  return new Map(runs.map((run) => {
    const traced = [...(tracesByInject.get(run.injectId) ?? [])].flatMap(([openaevAssetId, traces]) => (traces.length > 0 ? [openaevAssetId] : []));
    return [run.injectId, assetsCheckedBy(run, { groupMembers, tracedAssetIds: new Set(traced), latestRunByGroup })];
  }));
};

/** Of the assets each run checked, those it tested (`tlsPqcRunTestedAsset`), by inject id: the only runs an asset's findings follow. */
const testedAssetsByInject = (
  runs: ReadonlyArray<TlsPqcInjectRun>,
  checkedByInject: ReadonlyMap<string, ReadonlySet<string>>,
  tracesByInject: ReadonlyMap<string, TracesByAsset>,
): Map<string, Set<string>> => new Map(runs.map((run) => [
  run.injectId,
  new Set([...(checkedByInject.get(run.injectId) ?? [])]
    .filter((openaevAssetId) => tlsPqcRunTestedAsset(run, openaevAssetId, tracesByInject.get(run.injectId)?.get(openaevAssetId) ?? []))),
]));

/**
 * The scopes the latest run of an asset walked whole: the asset's own, and each port it proves it
 * tested; on an OpenAEV that exposes no report, every port the asset holds or is given a finding on,
 * as a run read its defects alone. A run reporting a line this reader does not recognise proves no
 * port.
 */
const enumeratedScopesOf = (run: TlsPqcInjectRun, openaevAssetId: string, knownScopes: ReadonlyArray<string>): Array<string> => {
  const assetScope = tlsPqcScope(openaevAssetId);
  const tested = testedPortsOf(run, openaevAssetId);
  if (tested === null) {
    return [...new Set([assetScope, ...knownScopes])];
  }
  if (unrecognisedTlsPqcFindingsOf(run, openaevAssetId).length > 0) {
    return [assetScope];
  }
  return [assetScope, ...[...tested.keys()].map((port) => tlsPqcScope(openaevAssetId, port))];
};

/**
 * The runs to read again at the next reading, oldest first: of the runs naming an asset still
 * unknown, the latest naming each such asset, since a newer run supersedes an older one on it.
 */
const leftOutRunsOf = (runs: ReadonlyArray<TlsPqcInjectRun>, unknown: ReadonlySet<string>, groupMembers: ReadonlyMap<string, ReadonlyArray<string>>): Array<TlsPqcInjectRun> => {
  const unknownOf = (run: TlsPqcInjectRun) => [...candidateAssetsOf(run, groupMembers)].filter((openaevAssetId) => unknown.has(openaevAssetId));
  const latestByAsset = new Map<string, TlsPqcInjectRun>();
  for (const run of runs) {
    for (const openaevAssetId of unknownOf(run)) {
      const latest = latestByAsset.get(openaevAssetId);
      if (latest === undefined || run.finishedAt.getTime() > latest.finishedAt.getTime()) {
        latestByAsset.set(openaevAssetId, run);
      }
    }
  }
  const kept = new Set(latestByAsset.values());
  return runs.filter((run) => kept.has(run)).toSorted((a, b) => a.finishedAt.getTime() - b.finishedAt.getTime());
};

/**
 * Reads the finished `tls-pqc` checks of one OpenAEV tenant and writes, for each asset a run tested,
 * every check of every port it proves it tested, passed or failed, and the defects it reports
 * elsewhere, each row naming its run. Every run newer
 * than what an asset holds writes its rows, so each is an occurrence of the checks; the latest then
 * closes what it no longer reports under the scopes it walked whole (`enumeratedScopesOf`): OpenAEV
 * keeps a finding once the server is fixed, so only the latest run tells what is still wrong.
 *
 * A run that reached an asset without testing it, and a port it did not reach, leave their checks as
 * they were. A target with no asset is skipped. A run older than what an asset already holds is not
 * read. The listing resumes where the last completed reading started, never more than thirty days
 * back; one cut short leaves the state where it was.
 *
 * An asset OpenCRQ does not know has `ensureInventory` run, at most once a day unless a run names an
 * asset no inventory left unknown before, and the runs are resolved again against the map it returns.
 * A run that still names an unknown asset files what it says of the others and is remembered by id:
 * each reading reads it again until its asset is known, a newer run naming that asset supersedes it,
 * or it is older than thirty days. At most `MAX_LEFT_OUT_RUNS` are remembered, the oldest dropped first.
 */
export const syncTlsPqcChecks = async (params: {
  client: OpenaevTlsPqcClient,
  svc: TlsPqcPhaseServices,
  connectorId: string,
  openaevTenantId: string,
  /** Builds the links of the runs read in this OpenAEV tenant. */
  linkTo: OpenaevLinker,
  assetIdMap: ReadonlyMap<string, string>,
  /** The inventory of this OpenAEV tenant, run at most once in the sync; null when it already ran. */
  ensureInventory: () => Promise<ReadonlyMap<string, string> | null>,
  signal: AbortSignal,
  now: () => Date,
}): Promise<{ written: number, assets: number }> => {
  const { client, svc, linkTo, connectorId, openaevTenantId, ensureInventory, signal, now } = params;
  const startedAt = now();
  const previous = await svc.openaevConnector.getTlsPqcState(connectorId, openaevTenantId);
  const floor = startedAt.getTime() - LOOKBACK_MS;
  const since = new Date(Math.max(previous?.cursor ? new Date(previous.cursor).getTime() : floor, floor));

  const listed = await readFinishedTlsPqcRuns({ client, openaevTenantId, since, signal });
  if (signal.aborted) {
    return { written: 0, assets: 0 };
  }
  const listedIds = new Set(listed.map((run) => run.injectId));
  const readAgain = await readLeftOutTlsPqcRuns(client, openaevTenantId, (previous?.leftOutInjectIds ?? []).filter((injectId) => !listedIds.has(injectId)), signal);
  if (signal.aborted) {
    return { written: 0, assets: 0 };
  }
  const expired = readAgain.filter((run) => run.finishedAt.getTime() < floor).length;
  if (expired > 0) {
    logWarn('OpenAEV tls-pqc runs left out for longer than the lookback are no longer read again', { openaevTenantId, runs: expired });
  }
  const rereadIds = new Set(readAgain.filter((run) => run.finishedAt.getTime() >= floor).map((run) => run.injectId));
  const runs = [...listed, ...readAgain.filter((run) => rereadIds.has(run.injectId))];

  const groupMembers = runs.some((run) => run.targetAssetGroupIds.length > 0) ? await readAssetGroupMembers(client, openaevTenantId) : new Map<string, Array<string>>();
  const unknownAssetsOf = (map: ReadonlyMap<string, string>) => new Set(runs.flatMap((run) => [...candidateAssetsOf(run, groupMembers)].filter((openaevAssetId) => !map.has(openaevAssetId))));
  const refusedBefore = new Set(previous?.refusedAssetIds ?? []);
  let assetIdMap = params.assetIdMap;
  let inventoryAskedAt = previous?.inventoryAskedAt ?? null;
  let inventoryFailed = false;
  const unknownBefore = unknownAssetsOf(assetIdMap);
  const inventoryDue = inventoryAskedAt === null
    || startedAt.getTime() - inventoryAskedAt.getTime() >= INVENTORY_RETRY_MS
    || [...unknownBefore].some((openaevAssetId) => !refusedBefore.has(openaevAssetId));
  if (unknownBefore.size > 0 && inventoryDue) {
    try {
      assetIdMap = await ensureInventory() ?? assetIdMap;
      inventoryAskedAt = startedAt;
    } catch (err) {
      inventoryFailed = true;
      logFromError(err, 'The OpenAEV inventory failed: tls-pqc results on assets OpenCRQ does not know are read again at the next reading', { openaevTenantId });
    }
    // An inventory cut short returns a partial map.
    if (signal.aborted) {
      return { written: 0, assets: 0 };
    }
  }
  const unknown = unknownAssetsOf(assetIdMap);
  const leftOut = leftOutRunsOf(runs, unknown, groupMembers);
  const remembered = leftOut.slice(-MAX_LEFT_OUT_RUNS);
  if (unknown.size > 0) {
    logWarn('OpenAEV tls-pqc results on assets OpenCRQ does not know were not filed', { openaevTenantId, assets: unknown.size, runsReadAgain: remembered.length });
  }
  if (leftOut.length > remembered.length) {
    logWarn('OpenAEV tls-pqc runs left out beyond the ones kept are no longer read again, the oldest first', { openaevTenantId, runs: leftOut.length - remembered.length });
  }
  const saveState = () => svc.openaevConnector.saveTlsPqcState({
    connectorId,
    openaevTenantId,
    cursor: startedAt.toISOString(),
    leftOutInjectIds: remembered.map((run) => run.injectId),
    // An asset counts as refused only once an inventory left it unknown.
    refusedAssetIds: [...unknown].filter((openaevAssetId) => !inventoryFailed || refusedBefore.has(openaevAssetId)),
    inventoryAskedAt,
  });
  const tracesByInject = await readTlsPqcTraces({ client, openaevTenantId, runs, groupMembers, assetIdMap, signal });
  // A trace read cut short would credit a run with too few assets, or its targets by deduction.
  if (signal.aborted) {
    return { written: 0, assets: 0 };
  }
  const testedByInject = testedAssetsByInject(runs, checkedAssetsByInject(runs, groupMembers, tracesByInject), tracesByInject);
  const latestByAsset = [...latestTlsPqcRunPerAsset(runs, testedByInject)].flatMap(([openaevAssetId, run]) => {
    const supportingAssetId = assetIdMap.get(openaevAssetId);
    return supportingAssetId === undefined ? [] : [{ openaevAssetId, supportingAssetId, run }];
  });
  const held = await svc.supportingAssets.findMisconfigurationObservedAtByScope(connectorId, latestByAsset.map(({ openaevAssetId }) => tlsPqcScope(openaevAssetId)));
  const heldByAssetScope = Map.groupBy([...held], ([scope]) => tlsPqcAssetScopeOf(scope));
  const heldAt = (openaevAssetId: string): number => Math.max(-Infinity, ...(heldByAssetScope.get(tlsPqcScope(openaevAssetId)) ?? []).map(([, at]) => at.getTime()));
  // A run read again holds, on the assets it was already filed on, exactly its own date.
  const alreadyHeld = (openaevAssetId: string, run: TlsPqcInjectRun) => heldAt(openaevAssetId) > run.finishedAt.getTime()
    || (rereadIds.has(run.injectId) && heldAt(openaevAssetId) === run.finishedAt.getTime());
  const current = latestByAsset.filter(({ openaevAssetId, run }) => !alreadyHeld(openaevAssetId, run));
  const stale = latestByAsset.filter(({ openaevAssetId, run }) => heldAt(openaevAssetId) > run.finishedAt.getTime()).length;
  if (stale > 0) {
    logWarn('OpenAEV tls-pqc checks older than the results already held were not read as the latest', { openaevTenantId, assets: stale });
  }
  if (current.length === 0) {
    if (!signal.aborted) {
      await saveState();
    }
    return { written: 0, assets: 0 };
  }

  const readAssets = new Set(current.map(({ openaevAssetId }) => openaevAssetId));
  const filedAssetsOf = (run: TlsPqcInjectRun) => [...(testedByInject.get(run.injectId) ?? [])].flatMap((openaevAssetId) => {
    const supportingAssetId = assetIdMap.get(openaevAssetId);
    return supportingAssetId === undefined || !readAssets.has(openaevAssetId) || alreadyHeld(openaevAssetId, run) ? [] : [{ openaevAssetId, supportingAssetId }];
  });
  const rowsOfRun = (run: TlsPqcInjectRun) => filedAssetsOf(run).flatMap(({ openaevAssetId, supportingAssetId }) => {
    const unrecognised = unrecognisedTlsPqcFindingsOf(run, openaevAssetId);
    if (unrecognised.length > 0) {
      logWarn('A tls-pqc finding has wording this reader does not know: the run passes no check of the asset and the line is kept as a finding', { injectId: run.injectId, openaevAssetId, findings: unrecognised.slice(0, 3) });
    }
    return buildTlsPqcMessages({ run, linkTo, openaevAssetId, supportingAssetId });
  });
  // One call per run, oldest first: two runs of a check in one call are two messages for one id, and only the later would stand.
  const rowsByRun = runs.toSorted((a, b) => a.finishedAt.getTime() - b.finishedAt.getTime()).map(rowsOfRun).filter((rows) => rows.length > 0);
  const rows = rowsByRun.flat();
  const checkRuns = runs.flatMap((run) => filedAssetsOf(run).map(({ supportingAssetId }) => ({ supportingAssetId, injectId: run.injectId, simulationId: run.simulationId })));
  // Taken before the findings are written, on the wall clock the evidence service stamps sources
  // with: the statement closes what this run did not report since.
  const enumeratedAt = new Date();
  const pairs = current.flatMap(({ openaevAssetId, supportingAssetId, run }) => enumeratedScopesOf(
    run,
    openaevAssetId,
    [
      ...(heldByAssetScope.get(tlsPqcScope(openaevAssetId)) ?? []).map(([scope]) => scope),
      ...rows.flatMap(({ scope }) => (scope?.startsWith(`${tlsPqcScope(openaevAssetId)}:`) ? [scope] : [])),
    ],
  ).map((scope) => ({ supportingAssetId, scope })));
  const unapplied = new Map<string, number>();
  await svc.openaevConnector.recordCheckRuns({ connectorId, runs: checkRuns });
  for (const runRows of rowsByRun) {
    tallyUnapplied(unapplied, await svc.supportingAssets.applyObservations(connectorId, runRows));
  }
  await svc.supportingAssets.applyStatement({ connectorId, pairs, asOf: enumeratedAt, reason: RETIREMENT_REASON });
  if (!signal.aborted) {
    await saveState();
  }
  logTrace('OpenAEV tls-pqc checks', { openaevTenantId, runs: runs.length, assets: current.length, rows: rows.length, ...(unapplied.size > 0 ? { notApplied: Object.fromEntries(unapplied) } : {}) });
  return { written: rows.length, assets: current.length };
};
