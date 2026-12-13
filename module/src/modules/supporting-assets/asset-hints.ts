import type { ObservationAssetHints } from './observation-message';
import type { AssetObservation } from './types';
import { hostKey, isFqdn, tier0Key } from './matchers/machine';
import { normalizeEndpointUrl, normalizeIdentifier, normalizeMacs, normalizeSid } from './normalization';

/** A message's hints as the identity matcher normalises the same values off a connector's asset. */
export interface NormalizedAssetHints {
  hostKeys: Array<string>,
  cloudIds: Array<string>,
  hardwareUuid: string | null,
  directoryDeviceId: string | null,
  macAddresses: Array<string>,
  defenderMachineId: string | null,
  endpointUrl: string | null,
  directoryObjectId: string | null,
  sid: string | null,
}

/** Null when no hint names anything the matcher can read. */
export const normalizeAssetHints = (hints: ObservationAssetHints | undefined): NormalizedAssetHints | null => {
  if (hints === undefined) {
    return null;
  }
  const normalized: NormalizedAssetHints = {
    hostKeys: [...new Set([hints.hostname, hints.fqdn].flatMap((name) => hostKey(name ?? null) ?? []))],
    cloudIds: [normalizeIdentifier(hints.cloudId) ?? []].flat(),
    hardwareUuid: normalizeIdentifier(hints.hardwareUuid),
    directoryDeviceId: normalizeIdentifier(hints.directoryDeviceId),
    macAddresses: normalizeMacs(hints.macAddresses),
    defenderMachineId: normalizeIdentifier(hints.defenderMachineId),
    endpointUrl: normalizeEndpointUrl(hints.endpointUrl),
    directoryObjectId: normalizeIdentifier(hints.directoryObjectId),
    sid: normalizeSid(hints.sid),
  };
  const empty = normalized.hostKeys.length === 0 && normalized.cloudIds.length === 0 && normalized.macAddresses.length === 0
    && [normalized.hardwareUuid, normalized.directoryDeviceId, normalized.defenderMachineId, normalized.endpointUrl, normalized.directoryObjectId, normalized.sid]
      .every((value) => value === null);
  return empty ? null : normalized;
};

/**
 * A short host name or an address names no asset on its own, between two connectors, for the identity
 * matcher: such a name is only read as a veto beside a stronger identifier.
 */
const namesAnAssetAlone = (h: NormalizedAssetHints): boolean => h.hostKeys.some(isFqdn) || h.cloudIds.length > 0 || h.macAddresses.length > 0
  || [h.hardwareUuid, h.directoryDeviceId, h.defenderMachineId, h.endpointUrl, h.directoryObjectId, h.sid].some((value) => value !== null);

/** A message's hints to match on, `too_weak` when it sent hints that could never name an asset, null when it sent none. */
export const readAssetHints = (hints: ObservationAssetHints | undefined): NormalizedAssetHints | 'too_weak' | null => {
  if (hints === undefined) {
    return null;
  }
  const normalized = normalizeAssetHints(hints);
  return normalized !== null && namesAnAssetAlone(normalized) ? normalized : 'too_weak';
};

const unique = (values: ReadonlyArray<string | null>): Array<string> => [...new Set(values.filter((value): value is string => value !== null))];

/**
 * What the candidate read of the identity matcher looks up for these hints: never a connector's own
 * asset id. A family is left out when no hint names it, since the read takes an empty family as no
 * condition at all.
 */
export const assetHintIdentities = (all: ReadonlyArray<NormalizedAssetHints>) => {
  const hostKeys = unique(all.flatMap((h) => h.hostKeys.filter(isFqdn)));
  const cloudIds = unique(all.flatMap((h) => h.cloudIds));
  const machine = {
    // A stored hostname keeps the root dot it was reported with, which the comparison key drops.
    hostnames: hostKeys.flatMap((key) => [key, `${key}.`]),
    hardwareUuids: unique(all.map((h) => h.hardwareUuid)),
    directoryDeviceIds: unique(all.map((h) => h.directoryDeviceId)),
    cloudVmIds: cloudIds,
    cloudResourceIds: cloudIds,
    macAddresses: unique(all.flatMap((h) => h.macAddresses)),
    // Read against both a Defender connector's own asset id and an MDE agent's reference.
    agentExternalReferences: unique(all.map((h) => h.defenderMachineId)),
  };
  return {
    sourceAssetIds: [],
    externalReferences: [],
    ...(Object.values(machine).some((values) => values.length > 0) ? { machine } : {}),
    aiTarget: { normalizedEndpointUrls: unique(all.map((h) => h.endpointUrl)) },
    identity: { directoryObjectIds: unique(all.map((h) => h.directoryObjectId)), sids: unique(all.map((h) => h.sid)) },
  };
};

export type AssetHintMatch = { assetId: string } | { several: true } | { tooWeak: true } | null;

interface Candidate {
  assetId: string,
  observation: AssetObservation,
}

type Tier = (hints: NormalizedAssetHints, observation: AssetObservation) => boolean;

const machine = (observation: AssetObservation) => (observation.properties?.family === 'machine' ? observation.properties : null);
const identity = (observation: AssetObservation) => (observation.properties?.family === 'identity' ? observation.properties : null);
const aiTarget = (observation: AssetObservation) => (observation.properties?.family === 'ai_target' ? observation.properties : null);

const differs = (hint: string | null, held: string | null | undefined): boolean => hint !== null && Boolean(held) && held !== hint;

const strongIdentifiersDisagree: Tier = (h, o) => {
  const props = machine(o);
  return differs(h.defenderMachineId, tier0Key(o)) || differs(h.hardwareUuid, props?.hardwareUuid) || differs(h.directoryDeviceId, props?.directoryDeviceId);
};

const hostnamesDisagree: Tier = (h, o) => {
  const held = hostKey(machine(o)?.hostname ?? null)?.split('.')[0];
  return held !== undefined && h.hostKeys.length > 0 && !h.hostKeys.some((key) => key.split('.')[0] === held);
};

const macsDisagree: Tier = (h, o) => {
  const held = machine(o)?.macAddresses ?? [];
  return held.length > 0 && h.macAddresses.length > 0 && !held.some((mac) => h.macAddresses.includes(mac));
};

/** The matcher's tiers, each with the vetoes it applies to a candidate. */
const TIERS: ReadonlyArray<{ matches: Tier, vetoed: Tier }> = [
  {
    matches: (h, o) => h.defenderMachineId !== null && machine(o) !== null && tier0Key(o) === h.defenderMachineId,
    vetoed: () => false,
  },
  {
    matches: (h, o) => h.hardwareUuid !== null && machine(o)?.hardwareUuid === h.hardwareUuid,
    vetoed: (h, o) => differs(h.defenderMachineId, tier0Key(o)),
  },
  {
    matches: (h, o) => h.directoryDeviceId !== null && machine(o)?.directoryDeviceId === h.directoryDeviceId,
    vetoed: (h, o) => differs(h.defenderMachineId, tier0Key(o)),
  },
  {
    matches: (h, o) => {
      const props = machine(o);
      return props !== null && h.cloudIds.some((id) => id === props.cloudVmId || id === props.cloudResourceId);
    },
    vetoed: (h, o) => differs(h.defenderMachineId, tier0Key(o)),
  },
  {
    matches: (h, o) => h.directoryObjectId !== null && identity(o)?.directoryObjectId === h.directoryObjectId,
    vetoed: () => false,
  },
  {
    matches: (h, o) => {
      const props = identity(o);
      return h.sid !== null && props !== null && (props.cloudSid === h.sid || props.onPremSid === h.sid);
    },
    vetoed: (h, o) => differs(h.directoryObjectId, identity(o)?.directoryObjectId),
  },
  {
    matches: (h, o) => h.endpointUrl !== null && aiTarget(o)?.normalizedEndpointUrl === h.endpointUrl,
    vetoed: () => false,
  },
  {
    matches: (h, o) => (machine(o)?.macAddresses ?? []).some((mac) => h.macAddresses.includes(mac)),
    vetoed: (h, o) => strongIdentifiersDisagree(h, o) || hostnamesDisagree(h, o),
  },
  {
    matches: (h, o) => {
      const key = hostKey(machine(o)?.hostname ?? null);
      return key !== null && isFqdn(key) && h.hostKeys.includes(key);
    },
    vetoed: (h, o) => strongIdentifiersDisagree(h, o) || macsDisagree(h, o),
  },
];

/**
 * The one asset a message's hints name among the candidates, or `several` when they name more than
 * one, whether on one tier or on two: the matcher keeps the asset its strongest key names, but a
 * message whose hints disagree is not sure enough of its asset to be written on either. A candidate
 * observation is one whose category belongs to its asset's family, as the matcher reads them.
 */
export const matchAssetHints = (hints: NormalizedAssetHints, candidates: ReadonlyArray<Candidate>): AssetHintMatch => {
  const observationsByAsset = Map.groupBy(candidates, (candidate) => candidate.assetId);
  const named = new Set(TIERS.flatMap((tier) => [...observationsByAsset].flatMap(([assetId, observations]) =>
    (observations.some(({ observation }) => tier.matches(hints, observation)) && !observations.some(({ observation }) => tier.vetoed(hints, observation)) ? [assetId] : []))));
  if (named.size > 1) {
    return { several: true };
  }
  const [assetId] = named;
  return assetId === undefined ? null : { assetId };
};
