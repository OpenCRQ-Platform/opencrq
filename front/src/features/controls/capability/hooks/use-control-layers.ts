import { useQueries } from '@tanstack/react-query';
import type { CapabilityDetail, ControlRef } from '../types/capability';
import { useTRPC } from '../../../../lib';

/** One layer of a control as its section reads it; `detail` is undefined while it loads. */
export interface ControlLayer {
  ref: ControlRef,
  detail: CapabilityDetail | undefined,
  /** What OpenAEV measured of it; null for a layer no check measures, undefined while it loads. */
  tests: {
    tested: number,
    inScope: number,
    passed: number,
    failed: number,
    /** The share of an asset a pass proves, in [0, 1]. */
    reach: number,
  } | null | undefined,
}

export const useControlLayers = (layers: ReadonlyArray<ControlRef>): Array<ControlLayer> => {
  const trpc = useTRPC();
  const details = useQueries({
    queries: layers.map((layer) => trpc.controlCapabilities.getControlCapability.queryOptions({ id: layer.id })),
  });
  const tests = useQueries({
    queries: layers.map((layer) => trpc.crqIndicators.getMeasuredControlTests.queryOptions({ capabilityExternalId: layer.externalId })),
  });
  return layers.map((ref, index) => ({
    ref,
    detail: details[index]?.data ?? undefined,
    tests: tests[index]?.isPending === false ? tests[index].data ?? null : undefined,
  }));
};
