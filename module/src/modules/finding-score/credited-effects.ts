import type { CapabilityFunction, ControlLinkEffect } from '../controls/capability/constants';
import type { SupportingAssetExposure } from '../supporting-assets/schema';
import { CONTROL_LINK_EFFECTS, LINK_EFFECT_FUNCTION } from '../controls/capability/constants';

/** Why the exploitation side does not credit a control a technique carries. */
export const SET_ASIDE_REASONS = ['observed_flaw', 'priced_access', 'after_intrusion'] as const;
export type SetAsideReason = typeof SET_ASIDE_REASONS[number];

const SET_ASIDE_BY_EFFECT: Readonly<Record<ControlLinkEffect, SetAsideReason | null>> = {
  removes_flaw: 'observed_flaw',
  identifies_flaw: 'observed_flaw',
  blocks_access: 'priced_access',
  resists: null,
  collects: null,
  watches: null,
  recognizes: null,
  contains: 'after_intrusion',
  evicts: 'after_intrusion',
  renders_unusable: 'after_intrusion',
  recovers: 'after_intrusion',
};

/** Declared, as opposed to the tenant's fallback for an unknown exposure. */
export const isExposureKnown = (exposure: SupportingAssetExposure): boolean => exposure !== 'unknown';

/**
 * The effects the exploitation side credits. A finding observes that its flaw is there and that the
 * attack reaches it: what removes or finds the flaw did not stop it, and a declared exposure is
 * already priced by the reachability. An unknown exposure prices nothing, so access controls keep
 * their credit there.
 */
export const exploitationEffects = (exposureKnown: boolean): Array<ControlLinkEffect> =>
  CONTROL_LINK_EFFECTS.filter((effect) => (effect === 'blocks_access'
    ? !exposureKnown
    : SET_ASIDE_BY_EFFECT[effect] === null));

/** The effects the impact side credits: every one a function reads, as the risk engines do. */
export const IMPACT_EFFECTS: ReadonlyArray<ControlLinkEffect> = CONTROL_LINK_EFFECTS
  .filter((effect) => LINK_EFFECT_FUNCTION[effect] !== null);

export const effectsReadingFunction = (
  effects: ReadonlyArray<ControlLinkEffect>,
  fn: CapabilityFunction,
): Array<ControlLinkEffect> => effects.filter((effect) => LINK_EFFECT_FUNCTION[effect] === fn);

/** The reason of the first effect, in taxonomy order, the exploitation side sets aside; null when it credits them all. */
export const setAsideReason = (effects: ReadonlyArray<ControlLinkEffect>): SetAsideReason | null =>
  CONTROL_LINK_EFFECTS
    .filter((effect) => effects.includes(effect))
    .map((effect) => SET_ASIDE_BY_EFFECT[effect])
    .find((reason) => reason !== null) ?? null;
