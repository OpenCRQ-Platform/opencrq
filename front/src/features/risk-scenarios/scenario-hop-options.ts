import { t } from '@lingui/core/macro';
import { DEPENDENCY_GRAPH_MAX_DEPTH } from '@app/module/client';
import type { FocusHops, FocusHopsOption } from '../../components/shared/column-graph-focus-hops-utils';
import { hopsDepth, hopsFromDepth } from '../../components/shared/column-graph-focus-hops-utils';

/** Only the scenario and the primary assets it targets are drawn at the first hop. */
export const SCENARIO_DEFAULT_HOPS: FocusHops = 1;

/** The depth of a focus centred on a scenario: its targeted primary assets are the first link. */
export const scenarioHopOptions = (): ReadonlyArray<FocusHopsOption> => [
  { value: 1, label: t`Targets only`, short: t`Targets` },
  { value: 2, label: t`+1`, short: '+1' },
  { value: 3, label: t`+2`, short: '+2' },
  { value: 'all', label: t`All`, short: t`All` },
];

/**
 * The depth of the dependency walk to fetch for a focus of `hops` links from the scenario. The
 * scenario sits one link before its primary assets, which the walk starts from, so it needs one
 * level less than the hops, and at least one for the graph to hold a link to draw.
 */
export const scenarioGraphDepth = (hops: FocusHops): number =>
  (hops === 'all' ? DEPENDENCY_GRAPH_MAX_DEPTH : Math.max(1, hopsDepth(hops, DEPENDENCY_GRAPH_MAX_DEPTH) - 1));

/** The choice reaching a walk of `depth`, the reverse of `scenarioGraphDepth`. */
export const scenarioHopsFromDepth = (depth: number): FocusHops => hopsFromDepth(depth + 1);
