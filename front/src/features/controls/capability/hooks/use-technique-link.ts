import { msg } from '@lingui/core/macro';
import type { AddableLinkEffect, CapabilityFunction } from '@app/module/client';
import { useMutation } from '@tanstack/react-query';
import { useTRPC } from '../../../../lib';

/** A control's link to a technique, on one function, whatever the effects reading it. */
export interface TechniqueLinkTarget {
  capabilityId: string,
  techniqueId: string,
  function: CapabilityFunction,
}

interface TechniqueLink {
  add: (target: { capabilityId: string, techniqueId: string, effect: AddableLinkEffect }) => void,
  /** The server restores a link the tenant removed but refuses to add it again. */
  restore: (target: TechniqueLinkTarget) => void,
  unlink: (target: TechniqueLinkTarget) => void,
  isPending: boolean,
}

export const useTechniqueLink = (onSuccess?: () => unknown): TechniqueLink => {
  const trpc = useTRPC();
  const linked = { meta: { successMessage: msg`Technique linked successfully.` }, onSuccess };
  const addTechnique = useMutation(trpc.controlCapabilities.addTechniqueOverride.mutationOptions(linked));
  const restoreTechnique = useMutation(trpc.controlCapabilities.restoreTechnique.mutationOptions(linked));
  const removeTechnique = useMutation(trpc.controlCapabilities.removeTechnique.mutationOptions({
    meta: { successMessage: msg`Technique unlinked successfully.` },
    onSuccess,
  }));
  return {
    add: (target) => addTechnique.mutate(target),
    restore: (target) => restoreTechnique.mutate(target),
    unlink: (target) => removeTechnique.mutate(target),
    isPending: addTechnique.isPending || restoreTechnique.isPending || removeTechnique.isPending,
  };
};
