/** How a dependency graph lays its nodes out: by the forces, or in layers. */
export type DependencyGraphView = 'columns' | 'layered';

export const DEPENDENCY_GRAPH_VIEWS: ReadonlyArray<DependencyGraphView> = ['columns', 'layered'];

/** What a dependency graph draws: its nodes laid out one way or the other, or what falls while assets fail. */
export type DependencyGraphLayout = DependencyGraphView | 'blast';
