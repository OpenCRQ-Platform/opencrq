import { t } from '@lingui/core/macro';
import { ChartScatter, Workflow, Zap } from 'lucide-react';
import type { ColumnGraphViews } from '../../components/shared/column-graph-toolbar';

export type DependencyGraphView = 'columns' | 'layered' | 'blast';

export const DEPENDENCY_GRAPH_VIEWS: ReadonlyArray<DependencyGraphView> = ['columns', 'layered', 'blast'];

interface DependencyGraphViewsOptions {
  /** The views the surface has, all of them by default. */
  views?: ReadonlyArray<DependencyGraphView>,
  /** Where the blast radius answers another question than what falls. */
  blastLabel?: string,
}

/** The same views, in the same words and icons, on every dependency graph. */
export const dependencyGraphViews = (
  value: DependencyGraphView,
  onChange: (view: DependencyGraphView) => void,
  { views = DEPENDENCY_GRAPH_VIEWS, blastLabel }: DependencyGraphViewsOptions = {},
): ColumnGraphViews<DependencyGraphView> => {
  const all: Record<DependencyGraphView, { label: string, icon: ColumnGraphViews<DependencyGraphView>['choices'][number]['icon'] }> = {
    columns: { label: t`What depends on what`, icon: <ChartScatter className="size-4" aria-hidden /> },
    layered: { label: t`In layers, the same each time`, icon: <Workflow className="size-4" aria-hidden /> },
    blast: { label: blastLabel ?? t`What falls (blast radius)`, icon: <Zap className="size-4" aria-hidden /> },
  };
  return { choices: views.map((view) => ({ value: view, ...all[view] })), value, onChange };
};
