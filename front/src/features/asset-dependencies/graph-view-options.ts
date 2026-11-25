import { t } from '@lingui/core/macro';
import type { GraphViewOption } from '../../components/shared/graph-view-switcher';

export type DependencyGraphView = 'columns' | 'blast';

/** The same two views, in the same words, on every dependency graph. */
export const dependencyGraphViewOptions = (): Array<GraphViewOption<DependencyGraphView>> => [
  { value: 'columns', label: t`What depends on what` },
  { value: 'blast', label: t`What falls (blast radius)` },
];
