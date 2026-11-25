import { t } from '@lingui/core/macro';
import type { GraphViewOption } from '../../components/shared/graph-view-switcher';

export type DependencyGraphView = 'columns' | 'layered' | 'blast';

export const DEPENDENCY_GRAPH_VIEWS: ReadonlyArray<DependencyGraphView> = ['columns', 'layered', 'blast'];

/** The same views, in the same words, on every dependency graph. */
export const dependencyGraphViewOptions = (): Array<GraphViewOption<DependencyGraphView>> => [
  { value: 'columns', label: t`What depends on what` },
  { value: 'layered', label: t`In layers, the same each time` },
  { value: 'blast', label: t`What falls (blast radius)` },
];
