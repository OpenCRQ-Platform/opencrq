import type { AssetObservation } from '../types';
import { createDisjointSets } from '../disjoint-sets';
import { identityFamilyOf } from '../identity-families';
import {
  hostKey, isFqdn, machineProperties, macsDisagree, platformsDisagree, strongIdentifiersDisagree, tier0Disagrees, tier0Key, TIER1_KINDS, tier1Value,
} from './machine';

/** One machine as its identifiers already establish it: every observation known to describe it. */
export interface Machine {
  id: string,
  observations: ReadonlyArray<AssetObservation>,
}

const isConnectorObserved = (machine: Machine): boolean => machine.observations.some((o) => o.origin === 'connector');

const hostKeyOf = (observation: AssetObservation): string | null => hostKey(machineProperties(observation).hostname);

const somePair = (a: Machine, b: Machine, test: (x: AssetObservation, y: AssetObservation) => boolean): boolean =>
  a.observations.some((x) => b.observations.some((y) => test(x, y)));

const sharesStrongIdentifier = (a: AssetObservation, b: AssetObservation): boolean => {
  const tier0 = tier0Key(a);
  return (tier0 !== null && tier0 === tier0Key(b)) || TIER1_KINDS.some((kind) => {
    const value = tier1Value(a, kind);
    return value !== null && value === tier1Value(b, kind);
  });
};

/** Between two connectors only a shared FQDN names one machine: a short name recurs across an estate. */
const connectorsShareNoFqdn = (a: Machine, b: Machine): boolean =>
  isConnectorObserved(a) && isConnectorObserved(b) && !somePair(a, b, (x, y) => {
    const key = hostKeyOf(x);
    return key !== null && isFqdn(key) && key === hostKeyOf(y);
  });

/**
 * True when nothing but a coincidence can give the two one hostname. A shared strong identifier
 * settles it first: a re-enrolled machine holds one hardware uuid and two directory ids.
 */
const areDifferentMachines = (a: Machine, b: Machine): boolean => {
  if (somePair(a, b, sharesStrongIdentifier) && !somePair(a, b, tier0Disagrees)) {
    return false;
  }
  return somePair(a, b, (x, y) => strongIdentifiersDisagree(x, y) || macsDisagree(x, y) || platformsDisagree(x, y))
    || connectorsShareNoFqdn(a, b);
};

const carriesEvidence = (machine: Machine): boolean => isConnectorObserved(machine) || machine.observations.some((o) => {
  const props = machineProperties(o);
  return tier0Key(o) !== null || TIER1_KINDS.some((kind) => tier1Value(o, kind) !== null) || props.macAddresses.length > 0 || props.platform !== null;
});

const holdsDifferentMachines = (machines: ReadonlyArray<Machine>): boolean => {
  const comparable = machines.filter(carriesEvidence);
  return comparable.some((a, i) => comparable.some((b, j) => i < j && areDifferentMachines(a, b)));
};

/** `srv01` and `srv01.corp.local` are two spellings of one name; two FQDNs are compared whole. */
const isSameHost = (a: string, b: string): boolean =>
  a === b || (isFqdn(a) !== isFqdn(b) && a.split('.')[0] === b.split('.')[0]);

/**
 * False for a name the machine no longer goes by. Undated observations do not say which of two names
 * came last, so neither is then trusted.
 */
const isCurrentName = (machine: Machine, key: string): boolean => {
  const named = machine.observations.flatMap((o) => {
    const name = hostKeyOf(o);
    return name === null ? [] : [{ isKey: isSameHost(name, key), seenAt: o.lastSeenAt?.getTime() }];
  });
  const newest = Math.max(...named.flatMap((n) => (n.isKey && n.seenAt !== undefined ? [n.seenAt] : [])));
  return named.every((n) => n.isKey || (n.seenAt !== undefined && n.seenAt < newest));
};

/**
 * The name tier: which machines are one on the strength of a hostname alone. Takes every machine at
 * once, because a name says something only when all its carriers can be one machine: when two of them
 * cannot, as with a vendor's default name, nobody is joined by it, whichever was reported first.
 * Carriers under a name they since dropped still count against it, but are not joined by it.
 *
 * Machines are compared inside one reported category. Answers the ids of each set, connector-observed
 * machines first, then in the order given.
 */
export const joinByHostname = (machines: ReadonlyArray<Machine>): Array<Array<string>> => {
  const carriersByName = new Map<string, { key: string, carriers: Set<Machine> }>();
  for (const machine of machines) {
    for (const observation of machine.observations) {
      const key = hostKeyOf(observation);
      if (key !== null && identityFamilyOf(observation.reportedCategoryId) === 'machine') {
        const name = `${observation.reportedCategoryId}::${key}`;
        const entry = carriersByName.get(name) ?? { key, carriers: new Set<Machine>() };
        entry.carriers.add(machine);
        carriersByName.set(name, entry);
      }
    }
  }

  const sets = createDisjointSets();
  for (const { key, carriers } of carriersByName.values()) {
    if (carriers.size < 2 || holdsDifferentMachines([...carriers])) {
      continue;
    }
    const [first, ...rest] = [...carriers].filter((machine) => isCurrentName(machine, key));
    for (const machine of rest) {
      sets.join(first.id, machine.id);
    }
  }

  const joined = new Map<string, Array<Machine>>();
  for (const machine of machines) {
    const root = sets.find(machine.id);
    joined.set(root, [...(joined.get(root) ?? []), machine]);
  }
  // A machine carrying a short name and an FQDN can bridge two others that share neither.
  return [...joined.values()]
    .filter((set) => set.length > 1 && !holdsDifferentMachines(set))
    .map((set) => [...set.filter(isConnectorObserved), ...set.filter((machine) => !isConnectorObserved(machine))].map((machine) => machine.id));
};
