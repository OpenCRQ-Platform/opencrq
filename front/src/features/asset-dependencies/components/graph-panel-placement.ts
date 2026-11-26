import { createContext } from 'react';

/**
 * Where the details panels of a graph stand: laid over the canvas, or in the column beside it that a
 * graph with a list of its own keeps, where a panel would otherwise cover most of a narrow drawing.
 */
export type GraphPanelPlacement = 'over-canvas' | 'beside';

/**
 * A details panel laid over the canvas: a column on the right, and under 800 px of canvas a sheet
 * above the toolbar of at most 45% of the canvas height, so the drawing keeps its width. The
 * arbitrary `@max-[800px]` variants avoid the names the design system ships unlayered.
 */
export const OVER_CANVAS_PANEL_CLASS = [
  'absolute right-4 top-4 z-10 flex max-h-[calc(100%-2rem-48px)] w-[320px] max-w-[calc(100%-2rem)] flex-col @[1100px]:w-[400px]',
  '@max-[800px]:inset-x-3 @max-[800px]:bottom-[60px] @max-[800px]:top-auto @max-[800px]:max-h-[calc((100%-48px)*0.45)] @max-[800px]:w-auto @max-[800px]:max-w-none',
  'rounded-md border border-elevation-subtle-soft bg-[var(--fds-bg-elevation-default-layer-1)] shadow-lg',
].join(' ');

export const GraphPanelPlacementContext = createContext<GraphPanelPlacement>('over-canvas');
