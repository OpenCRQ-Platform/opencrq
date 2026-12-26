import type { AssetObservation } from '../types';
import type { IdentityFamily } from '../identity-families';
import type { AssetMatch, AssetMatchKey } from './match';
import { buildAiTargetIdentityIndex } from './ai-target';
import { buildApplicationIdentityIndex } from './application';
import { buildIdentityIdentityIndex } from './identity';
import { buildMachineIdentityIndex } from './machine';

export interface FamilyIdentityIndex {
  match: (observation: AssetObservation) => AssetMatch | undefined,
  register: (assetId: string, observation: AssetObservation) => void,
  /**
   * True when this asset's registered observations carry a strong identifier the incoming one
   * contradicts. The common tier joins on equality alone, with nothing of its own to corroborate
   * it, so it asks the family whether the match it found is one the family would refuse.
   */
  disagreesWith: (assetId: string, observation: AssetObservation) => boolean,
}

export type FamilyMatcherFactory = () => FamilyIdentityIndex;

interface SingleKeyIndex extends Omit<FamilyIdentityIndex, 'match'> {
  resolve: (observation: AssetObservation) => string | undefined,
}

const matchingOn = (key: AssetMatchKey, factory: () => SingleKeyIndex): FamilyMatcherFactory => () => {
  const { resolve, register, disagreesWith } = factory();
  return {
    match: (observation) => {
      const assetId = resolve(observation);
      return assetId === undefined ? undefined : { assetId, key };
    },
    register,
    disagreesWith,
  };
};

/**
 * Which family has a matcher at all. A family absent here (`security_platform`, `unclassified`)
 * never fuses two observations, however much they agree — it is an entry waiting for a connector,
 * not a ladder with zero rungs.
 *
 * `application` got its matcher once XTM One became its second reporter (opencrq #767): its URL,
 * then an address-like name, because OpenAEV serves `asset_url` only on the endpoint branch of its
 * asset mapper, so an application it stores as a generic asset reaches us named by its FQDN alone.
 */
export const MATCHER_BY_FAMILY: Partial<Record<IdentityFamily, FamilyMatcherFactory>> = {
  machine: buildMachineIdentityIndex,
  ai_target: matchingOn('aiEndpoint', buildAiTargetIdentityIndex),
  application: matchingOn('applicationAddress', buildApplicationIdentityIndex),
  identity: matchingOn('directoryAccount', buildIdentityIdentityIndex),
};

export const isFamilyMatchable = (family: IdentityFamily): boolean => MATCHER_BY_FAMILY[family] !== undefined;
