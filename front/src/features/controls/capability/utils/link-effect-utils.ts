import type { AddableLinkEffect, CapabilityFunction, ControlLinkEffect } from '@app/module/client';
import { ADDABLE_LINK_EFFECTS, CONTROL_LINK_EFFECTS, LINK_EFFECT_FUNCTION } from '@app/module/client';
import type { UnreadLink } from '../types/capability';

/** The effects a tenant can link a technique with on that function, in the catalogue's order. */
export const addableEffectsOf = (capabilityFunction: CapabilityFunction): Array<AddableLinkEffect> =>
  ADDABLE_LINK_EFFECTS.filter((effect) => LINK_EFFECT_FUNCTION[effect] === capabilityFunction);

/** How many techniques each unread effect links, in the catalogue's order of effects. */
export const unreadLinkCounts = (links: ReadonlyArray<UnreadLink>): Array<{ effect: ControlLinkEffect, count: number }> => {
  const counts = new Map<ControlLinkEffect, number>();
  for (const link of links) {
    counts.set(link.effect, (counts.get(link.effect) ?? 0) + 1);
  }
  return CONTROL_LINK_EFFECTS
    .filter((effect) => counts.has(effect))
    .map((effect) => ({ effect, count: counts.get(effect)! }));
};
