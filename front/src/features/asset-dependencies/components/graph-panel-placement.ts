import { createContext } from 'react';

/**
 * Where the details panels of a graph stand: laid over the canvas, or in the column beside it that a
 * graph with a list of its own keeps, where a panel would otherwise cover most of a narrow drawing.
 */
export type GraphPanelPlacement = 'over-canvas' | 'beside';

export const GraphPanelPlacementContext = createContext<GraphPanelPlacement>('over-canvas');
