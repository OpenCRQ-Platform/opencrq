import { Button, Chip, Menu, MenuContent, MenuLabel, MenuSeparator, MenuTrigger, Paper, Text } from '@filigran/design-system';
import { toast } from '@filigran/ui';
import { plural, t } from '@lingui/core/macro';
import { ArrowDownToDot, ArrowDownUp, ArrowUpFromDot, Cable, Columns3, Copy, Eye, EyeOff, Focus, Group, ImageIcon, Keyboard, LassoSelect, Link2, List, ListChecks, LocateFixed, Maximize, Minimize, Network, Orbit, Pin, PinOff, Radar, Repeat, Route, Scan, Spline, SquareDashed, SquareDashedMousePointer, SquareDashedX, UnfoldHorizontal, Unlink, WandSparkles, Waypoints, Workflow, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { FocusEvent, KeyboardEvent, MouseEvent, PointerEvent, ReactElement, ReactNode, RefObject } from 'react';
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import ForceGraph2D from 'react-force-graph-2d';
import type { ForceGraphMethods, LinkObject, NodeObject } from 'react-force-graph-2d';
import type { FitBox, Frame, ScreenRect } from './column-graph-framing';
import type { SavedNodePosition } from './column-graph-arrangement';
import type { FocusHops, FocusHopsOption, FocusScope } from './column-graph-focus-hops-utils';
import type { NodeMemory, NodeMove } from './column-graph-focus-utils';
import type { CentredLayout, SourceBox } from './radial-layout-utils';
import type { Box, Curve, Extent, Point } from './column-graph-geometry';
import type { GraphShortcut } from './column-graph-keyboard';
import type { ColumnGraphSearchHandle } from './column-graph-search';
import type { SearchCandidate } from './column-graph-search-utils';
import type { ScreenDisc } from './column-graph-link-draw';
import type { Footprint, Home } from './column-graph-forces';
import type { LinkLabelRequest } from './column-graph-link-labels-utils';
import type { LabelDetail } from './column-graph-paint';
import type { CaptionBox, LoopTag } from './column-graph-utils';
import type { GraphImageCaption } from './graph-image-export';
import type { GraphSelection, LinksOfNodes, SelectedElement } from './column-graph-selection-utils';
import type { Modifiers, SelectionShape, SelectionTool, SelectionType } from './column-graph-selection';
import type { ColumnGraphToolbarSlots, ToolbarAction, ToolbarMenuEntry } from './column-graph-toolbar';
import type { FocusForm } from './column-graph-toolbar-utils';
import type { ColumnGraphNoticeKind, ColumnGraphStatus } from './column-graph-notice';
import type { KeptGraphState } from './column-graph-kept-state';
import type { LayeredLayout, LinkRoute } from './graph-layered-layout';
import { formatDate } from '../../utils/date-utils';
import { arrangementToSave, pinSaved, placeBesideSavedNeighbours, positionsSignature } from './column-graph-arrangement';
import { bowedCurve, boxContains, distanceToCurve, edgeCurve, straightCurve } from './column-graph-geometry';
import { paintLinkLabels } from './column-graph-link-labels';
import { labelSpots, linkLabelSize, linkLabelsReadable, strokedSegments } from './column-graph-link-labels-utils';
import { boxesClearAt, fitBoxOf, frameBoxes, keptViewApplies, largestMove, nodeSetDigest } from './column-graph-framing';
import { forgetGraphState, keepGraphState, peekGraphState } from './column-graph-kept-state';
import { ColumnGraphFocusHops, defaultFocusHopsOptions, focusHopsNote, focusHopsTitle } from './column-graph-focus-hops';
import { DEFAULT_FOCUS_HOPS, focusReach, hiddenNeighbours, sameCentreIds } from './column-graph-focus-hops-utils';
import { centreNameHalfWidth, focusChipText, focusFadedIds, focusSpacing, glideAlong, recallNodes, rememberNodes } from './column-graph-focus-utils';
import { TooltipHint, TooltipHintProvider } from './tooltip-hint';
import { clusterForce, collideForce, freeIds, homeForce, letGo, nameFootprint, settle, unheldIds, weightedPullForce } from './column-graph-forces';
import { useStoredLegend } from './use-stored-legend';
import { useLinkDrawGesture } from './column-graph-link-draw';
import { easeInOutCubic, GLIDE_MS, mix, prefersReducedMotion } from './column-graph-motion';
import { ARROW_LENGTH, canvasFont, captionUnit, EMPHASISED_NAME_WIDTH_FACTOR, fadedAlpha, fitLabel, HALO_GAP, HALO_WIDTH, HOVER_HALO_ALPHA, HOVER_HALO_WIDTH, LABEL_TEXT, labelDetail, MARKED_HALO_ALPHA, MAX_LABEL_WIDTH, MIN_TEXT_SCALE, MIN_ZOOM, NAME_PILL_ALLOWANCE, nameHalfWidth, NODE_RADIUS, paintHalo, readCanvasColor } from './column-graph-paint';
import { pointerCursor } from './column-graph-cursor-utils';
import { activeFilterCount } from './column-graph-filters-utils';
import { ColumnGraphNotice } from './column-graph-notice';
import { emptyKindOf } from './column-graph-notice-utils';
import { ColumnGraphLegend } from './column-graph-legend';
import { isLegendFoldedByPanel, isLegendVisible } from './column-graph-legend-utils';
import { isOverlayOpen, isTypingTarget, listIndexAfter, shortcutOf } from './column-graph-keyboard';
import { ColumnGraphSearch } from './column-graph-search';
import { shortestPath } from './column-graph-path-utils';
import { SelectionGesture } from './column-graph-selection';
import { ShortcutsDialog, ToolHint } from './column-graph-shortcuts-dialog';
import { ColumnGraphToolbar, MenuEntries } from './column-graph-toolbar';
import { GRAPH_TOOLBAR_HEIGHT } from './column-graph-toolbar-utils';
import {
  EMPTY_SELECTION,
  invertedNodes,
  isAdditiveGesture,
  isElement,
  isOnly,
  keptIn,
  linksOfNodes,
  moveAlong,
  orphanedBy,
  pinWhereTheyStand,
  pointInPolygon,
  pointInRectangle,
  readHiddenIds,
  rectangleOf,
  sameElement,
  selectionHighlight,
  selectionOf,
  selectionSize,
  strandedBy,
  toggleInSelection,
  withNeighbours,
  withNodes,
  writeHiddenIds,
} from './column-graph-selection-utils';
import { laneRoute, layeredLayout, passRoute, slideAlong } from './graph-layered-layout';
import { hitReach, nodeHitAt, pinUnlinkedBelow, placeCard, placeLoopTags, spreadPeersOnce } from './column-graph-utils';
import { setGraphInColumns, useGraphInColumns } from './graph-in-columns';
import { depthStepLabel, graphHistoryActions, useGraphHistory } from './graph-history';
import { useLatest } from './use-latest';
import { legendRowsHidden, showLegendRowsAgain, undoableFilters, undoableLegend } from './column-graph-undoable';
import { boundsOf, freestAngle, layOutAroundCentres } from './radial-layout-utils';
import { downloadCanvasAsPng, graphImageFileName, isoDay, readImagePalette, renderGraphImage } from './graph-image-export';

/** Along the chain, so it has to clear a label of its own width rather than a node's diameter. */
export const LEVEL_DISTANCE = 260;
const CHARGE_STRENGTH = -350;
const LINK_DISTANCE = 90;
/**
 * Solved before the first paint, so the reader never watches the drawing settle: only the cooldown
 * after it is animated, and it has little left to move.
 */
const WARMUP_TICKS = 160;
const COOLDOWN_TICKS = 40;
/**
 * A free layout settles before its first paint too, and stops on the cooling factor rather than a
 * tick count. A later change is not warmed up: the reader follows each node to its new place.
 */
const FREE_WARMUP_TICKS = 300;
/** A cap: the cooling factor stops the engine sooner, but a drag's reheat would otherwise run it for good. */
const FREE_COOLDOWN_TICKS = 400;
const FREE_ALPHA_MIN = 0.002;
/** force-graph's own default, passed so that `settle` cools at the engine's pace. */
const ALPHA_DECAY = 0.0228;
const VELOCITY_DECAY = 0.35;
/** Every force the engine ticks, force-graph's and ours, which `settle` has to tick too. */
const FORCE_NAMES = ['link', 'charge', 'center', 'ring', 'anchor', 'column', 'gravityX', 'gravityY', 'collide', 'cluster', 'weight'];
/** Every node of a free layout pushes alike and every link pulls with d3's own strength: the shape comes from who is linked to whom alone. */
const FREE_CHARGE_STRENGTH = -600;
/** What the heaviest node adds, times the even charge, to its push, its footprint and its pull to the centre. */
const WEIGHT_CHARGE_GAIN = 2.5;
const WEIGHT_FOOTPRINT_GAIN = 1.2;
const WEIGHT_CENTRE_PULL = 0.12;
const FREE_LINK_DISTANCE = 100;
/** Pulls a node towards its column while the graph is arranged in columns, loose enough for a node to leave it when dragged. */
const COLUMN_PULL = 1;
/** Pulls a node onto its ring: the ring is what the layout means, so it holds harder than a column. */
const RING_PULL = 1;
/**
 * Holds a node near the place its caller gave it, the angle of a ring layout or the height of a
 * column, so the sectors that keep branches from crossing or a grid survive the forces; a drag still
 * moves it anywhere.
 */
const ANCHOR_PULL = 0.2;
/** Barely more than the collision: the ring, not the repulsion, says how far a node stands. */
const RING_CHARGE_STRENGTH = -60;
/** A link between two columns would pull its ends level, so in columns links barely pull and the repulsion spreads a column. */
const COLUMN_LINK_STRENGTH = 0.08;
/** A dense drawing's column links pull harder, which lines their ends up and cuts the drawing's height. */
const DENSE_COLUMN_LINK_STRENGTH = 0.4;
const DENSE_COLUMN_LINK_DISTANCE = 90;
const CLUSTER_PULL = 0.1;
/** Links of a ring layout barely pull, or a branch would fold its children inside their ring. */
const RING_LINK_STRENGTH = 0.05;
/**
 * Keeps a part linked to nothing from drifting off, which the fit would then shrink the drawing to
 * follow. Harder across than along: a card is wider than tall, and so is a name beside its node.
 */
const GRAVITY_X = 0.01;
const GRAVITY_Y = 0.07;
/** How far past its own ink a node keeps the next one in a free layout, for the name drawn beside or under it. */
const COLLIDE_ALLOWANCE = 34;
/** Graph units a node's box keeps past what its caller measured, so two names never touch. */
const BOX_MARGIN = 8;
const COLLIDE_STRENGTH = 0.7;
const PIN_MARK_RADIUS = 4;
/** Between a node's outline and the line touching it, so neither runs under the other's ink. */
const LINK_GAP = 3;
/** Screen pixels either side of a curve a click still lands on, for a link whose pill is hidden. */
const EDGE_HIT_PX = 5;
const COLUMN_TOLERANCE = 20;
const COLUMN_SPACING_STRENGTH = 0.5;
/** Enough for one frame to settle a column, so the spacing does not depend on how long the loop runs. */
const COLUMN_SPACING_PASSES = 12;
/** The first frame settles the columns the warm-up left, so the drawing appears already spread. */
const FIRST_FRAME_SPACING_PASSES = 200;
/** How many frames the view is framed and the columns spread, before it is left to the reader. */
const FIT_FRAMES = 90;
/** Screen pixels between the outermost name and the room the fit leaves the drawing. */
const FIT_MARGIN = 16;
/** Graph units a node may move in one frame and still count as at rest, held for `SETTLED_QUIET_FRAMES` frames in a row. */
const SETTLED_MOVE = 0.4;
const SETTLED_QUIET_FRAMES = 8;
/** Enough frames for the engine's cooldown to run out, so a drawing that never rests is still framed. */
const SETTLE_FRAMES = 420;
/** A short chain would otherwise be fitted to fill the card, blowing every glyph up. */
const MAX_FIT_ZOOM = 1.2;
const ZOOM_STEP = 1.4;
const WHEEL_ZOOM_STEP = 1.2;
const ZOOM_MS = 220;
const ZOOM_STEP_MS = 300;
/** Screen pixels a node must sit inside the canvas edge to count as in view, its label included. */
const FOLLOW_MARGIN = 60;
/** Graph units kept under the lowest node framed, for its name. */
const CAPTION_ALLOWANCE = 40;
/** Each pass lays the centres out again at the zoom the previous one was fitted at, which a wider ring lowers. */
const CENTRE_NAME_PASSES = 3;
const FRAMING_ZOOM_OUT = 0.6;
/** Screen pixels per graph unit of a name's size at a zoom: a name stops shrinking past `MIN_TEXT_SCALE`. */
const textScaleAt = (zoom: number): number => Math.max(zoom, MIN_TEXT_SCALE);
const MAX_ZOOM = 12;
/** force-graph shows a node's `name` in a tooltip of its own by default. */
const NO_LABEL = (): string => '';
/** How long the pointer rests on a node before its card opens, and how long the card outlives the pointer leaving. */
const HOVER_OPEN_MS = 280;
const HOVER_CLOSE_MS = 220;
const CARD_WIDTH = 300;
/** Screen pixels between the pointer and the card. */
const CARD_OFFSET = 16;
/** The height a card is placed for until it is measured. */
const CARD_ESTIMATED_HEIGHT = 160;
/** Between a side panel and the canvas's right edge. */
const SIDE_PANEL_MARGIN_PX = 16;
/** Screen pixels a press travels before it counts as a pan rather than a click. */
const PAN_THRESHOLD_PX = 4;
/** A drop saves once the reader pauses, so pinning several nodes in a row sends one write. */
const ARRANGEMENT_SAVE_DELAY_MS = 400;
/** Screen pixels between a node's edge and the menu its keyboard gesture opens. */
const KEYBOARD_MENU_GAP = 4;
/** macOS opens the context menu on a Control click, which reports the left button. */
const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);

/** A right button released further than this, in screen pixels, from where it was pressed is a drag, not a menu request. */
export const CONTEXT_MENU_MOVE_TOLERANCE = 4;

export interface ColumnGraphNodeAction {
  id: string,
  label: string,
  icon: ReactNode,
  onSelect: () => void,
  /** Why the action cannot run on this node: it stays in the menu, greyed out, with this under its label. */
  disabledReason?: string,
  /** A line under the label in the menu, for what the label leaves out. */
  caption?: string,
  /** Where the toolbar shows it as an action on the selection: Selection unless it creates something. */
  toolbarGroup?: 'selection' | 'create',
}

/** A node's context menu: its name, which titles the menu and which the menu copies, and the caller's actions. */
export interface ColumnGraphNodeMenu {
  name: string,
  actions: ReadonlyArray<ColumnGraphNodeAction>,
}

/**
 * Spread on the button of the accessible list that stands for a node, so the context-menu key and
 * Shift+F10 on it open the node's menu on the canvas.
 */
export const columnGraphNodeItem = (nodeId: string): { 'data-column-graph-node': string } => ({ 'data-column-graph-node': nodeId });

/**
 * Spread on an element its caller lays over the canvas, a sibling of the graph, so the framing keeps
 * the drawing clear of it.
 */
export const columnGraphPanel = { 'data-column-graph-panel': '' } as const;

const nodeItemIdOf = (target: EventTarget): string | null =>
  (target instanceof Element ? target.closest<HTMLElement>('[data-column-graph-node]')?.dataset.columnGraphNode ?? null : null);

/** Spread on the button of the accessible list that stands for a link, so the canvas marks it while the keyboard is on it. */
export const columnGraphLinkItem = (linkId: string): { 'data-column-graph-link': string } => ({ 'data-column-graph-link': linkId });

const itemElementOf = (target: EventTarget | null): SelectedElement | null => {
  if (!(target instanceof Element)) {
    return null;
  }
  const nodeId = nodeItemIdOf(target);
  if (nodeId !== null) {
    return { kind: 'node', id: nodeId };
  }
  const linkId = target.closest<HTMLElement>('[data-column-graph-link]')?.dataset.columnGraphLink;
  return linkId === undefined ? null : { kind: 'link', id: linkId };
};

// eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS selector, not copy
const LIST_ITEMS = 'button, a[href], [role="button"]';
/** The keys that enter the list of elements from its last one when no element is current. */
// eslint-disable-next-line lingui/no-unlocalized-strings -- key names, not copy
const BACKWARD_KEYS = new Set(['ArrowUp', 'ArrowLeft', 'PageUp', 'End']);
/** How long after the shortcuts dialog closes its scroll lock may still be giving the page its scrollbar back. */
const DIALOG_SETTLE_MS = 400;

const releaseAllLabel = (): string => t`Release the nodes and re-apply the forces`;

type GraphArrangement = 'forces' | 'columns' | 'layers';

const arrangementLabel = (arrangement: GraphArrangement): string => {
  switch (arrangement) {
    case 'forces': return t`arrange by forces`;
    case 'columns': return t`arrange in columns`;
    case 'layers': return t`arrange in layers`;
  }
};

type GenericAction = 'pin' | 'copy-name' | 'expand-neighbours' | 'show-link' | 'release-all' | 'recentre' | 'focus' | 'focus-selection' | 'focus-leave'
  | 'toggle-picked' | 'select-neighbours' | 'hide' | 'select-all' | 'invert' | 'clear-selection' | 'show-hidden' | 'shortest-path'
  | `selection:${string}`;

/**
 * The entries every node, link or graph has touch the graph's refs, which the React Compiler allows only
 * in a handler written in the JSX: each is named here and run from there.
 */
type MenuEntry = Omit<ColumnGraphNodeAction, 'onSelect'> & {
  run: (() => void) | GenericAction,
  /** Shown as a key cap, for an entry the key does the same as. */
  shortcut?: GraphShortcut,
  /** A submenu, in place of `run`. */
  entries?: ReadonlyArray<ToolbarMenuEntry>,
};

/** What a context menu is titled by: the element under the pointer, the selection, the graph. */
interface MenuSection {
  key: 'element' | 'selection' | 'graph',
  entries: ReadonlyArray<MenuEntry>,
}

type MenuTarget = { kind: 'node', nodeId: string, pinned: boolean } | { kind: 'link', linkId: string } | { kind: 'canvas' };

interface OpenMenu {
  target: MenuTarget,
  /** Where the menu opens, in the canvas's own pixels. */
  x: number,
  y: number,
  /** The accessible item the keyboard opened it from, which takes the focus back when it closes. */
  returnFocus: HTMLElement | null,
}
/** A focus on some nodes, which holds for as long as the drawing, the layout and the arrangement it was laid out for stay on screen. */
interface FocusState<G> {
  centreIds: ReadonlyArray<string>,
  hops: FocusHops,
  /** Nodes beyond the depth the reader added by expanding a node drawn, kept until the depth changes. */
  extraIds: ReadonlySet<string>,
  beyond: number,
  /** The nodes and links within the depth, the very objects of the whole drawing: the simulation moves them. */
  shown: G,
  layout: CentredLayout,
  /** Drawn faded: the nodes no link reaches from a centre, and the links between them. */
  fadedIds: ReadonlySet<string>,
  /** Where each ring's label goes, clear of the nodes. */
  labelAngles: ReadonlyArray<number>,
  data: object,
  layoutName: ColumnGraphLayout,
  inColumns: boolean,
}

/** What leaving a focus gives back: the nodes as they were drawn, for the drawing the focus was made on. */
interface FocusMemory {
  data: object,
  layoutName: ColumnGraphLayout,
  inColumns: boolean,
  memory: Map<string, NodeMemory>,
}

/** The animation clock, read through a function of its own so a render never reads it. */
const clockNow = (): number => performance.now();

/** Screen pixels of the ring labels' text, which keep their size at every zoom. */
const FOCUS_LABEL_PX = 11;
const FOCUS_RING_ALPHA = 0.35;
const FOCUS_LABEL_ALPHA = 0.9;
const FOCUS_PILL_PADDING = 10;
const FOCUS_PILL_HEIGHT = 16;
/** Screen pixels the mark of a centre never shrinks under, and its ring's width. */
const FOCUS_CENTRE_MIN_PX = 10;
const FOCUS_CENTRE_HALO_PX = 3;
const FOCUS_CENTRE_HALO_ALPHA = 0.9;
const FOCUS_LABEL_CANDIDATES = 24;
const FOCUS_LABEL_CLEARANCE = 60;

/** How long the nodes take to slide to their places in the layered layout, as OpenCTI's layout changes do. */
const LAYERED_MOVE_MS = 480;
/** Enough frames for the engine, whose ticks are what repaints, to outlast the slide. */
const LAYERED_COOLDOWN_TICKS = 60;
/** Screen pixels of the pill on the lane of a link that closes a loop. */
const LOOP_TAG_TEXT_PX = 9;
const LOOP_TAG_HEIGHT_PX = 14;
const LOOP_TAG_PADDING_PX = 5;
const LOOP_TAG_GAP_PX = 4;
/** What a loop's tag takes about its lane in a fit, in graph units at the text scale. */
const LOOP_TAG_FIT_HALF_WIDTH = 36;
const LOOP_TAG_FIT_HALF_HEIGHT = 12;
/** Screen pixels between a loop pill and the text that names its link. */
const LOOP_HINT_OFFSET = 14;
const LOOP_HINT_MAX_WIDTH = 280;
/** Graph units a node is taken to reach under its centre, its name included, when its caller measures no box. */
const CAPTION_REACH = 40;
const NO_NODES: ReadonlyArray<never> = [];
const NO_IDS: ReadonlySet<string> = new Set();

/** Where the nodes stand and which ones the reader holds, which a step that moves them gives back. */
interface Placement {
  held: ReadonlySet<string>,
  at: ReadonlyMap<string, { x?: number, y?: number, fx?: number, fy?: number }>,
}

/** How long a click waits for the caller's selection to answer it, past which a change is not the click's. */
const SELECTION_ANSWER_MS = 2000;

const decodeElement = (key: string): SelectedElement | null => {
  const separator = key.indexOf(':');
  const kind = key.slice(0, separator);
  return kind === 'node' || kind === 'link' ? { kind, id: key.slice(separator + 1) } : null;
};

interface FocusShape {
  centreIds: ReadonlyArray<string>,
  hops: FocusHops,
  extraIds: ReadonlySet<string>,
}

const expandNeighboursLabel = (count: number): string => (count === 0
  ? t`Expand its neighbours`
  : plural(count, { one: 'Expand its # neighbour beyond the depth', other: 'Expand its # neighbours beyond the depth' }));
/** Graph units an exported image keeps beside a node whose caller measures no box, for a name a painter writes beside it. */
const EXPORT_SIDE_NAME_WIDTH = 220;
/** Graph units between a node and the first of the nodes born next to it, each next one a little further round. */
const BORN_NEAR_RADIUS = 24;
const BORN_NEAR_STEP = 6;
/** The golden angle, which spreads any number of nodes born at one point without two landing together. */
const BORN_NEAR_ANGLE = 2.39996;

/** The closest the view comes on a node it locates, which then reads at a glance among its neighbours. */
const LOCATE_ZOOM = 2.5;
/** Screen pixels between a node's halo and the dashed ring that marks where the keyboard is. */
const CURSOR_GAP = 4;
/** A context-menu key the page answered within this many milliseconds keeps the browser's own menu shut. */
const MENU_KEY_WINDOW_MS = 1000;
/** The closest a framed selection comes, so a single node framed does not fill the canvas. */
const MAX_SELECTION_ZOOM = 2;
const PICKED_HALO_ALPHA = 0.55;
/** Graph units across the band painted under a selected link. */
const PICKED_LINK_WIDTH = 8;
const PICKED_LINK_ALPHA = 0.3;

export interface ColumnGraphSelectionLabels {
  /** The total of the nodes drawn and not faded out, which selects them when pressed. */
  nodes: (nodeCount: number) => string,
  /** The same for the links. */
  links: (linkCount: number) => string,
  selected: (selectedCount: number, total: number) => string,
  showHidden: (hiddenCount: number) => string,
}

/**
 * Selecting several elements at once, by an additive click, a box or a free outline, and hiding
 * nodes. The caller keeps showing the details of one element, `current`, which a plain click selects
 * through `onNodeClick` and `onLinkClick`: a wider selection asks it to let go of that one.
 */
/** What the selection actions of a place read of the view: the links from the centre while a focus is on, `null` otherwise. */
export interface ColumnGraphSelectionContext {
  hops: FocusHops | null,
}

export interface ColumnGraphSelection<N extends ColumnGraphNode> {
  current: SelectedElement | null,
  labels: ColumnGraphSelectionLabels,
  /** Every node by default; one that is not stays out of a box, a type, all and the inverse. */
  isSelectable?: (node: N) => boolean,
  /** What a node is, for selecting by type: `null` leaves it out of every type. */
  nodeType?: (node: N) => { id: string, label: string } | null,
  /**
   * Named readings of the drawing, offered in the Select menu after "Select by type": each selects
   * the nodes it lists that are drawn and selectable, with their count, fades the rest and frames them.
   */
  readings?: ReadonlyArray<ColumnGraphReading>,
  /**
   * What the caller does with the selected nodes, which it is given in the order they were picked:
   * offered in the toolbar and in the menus, greyed out under its `disabledReason`. The
   * graph lets go of its selection once one has run.
   */
  actions?: (nodeIds: ReadonlyArray<string>, context: ColumnGraphSelectionContext) => ReadonlyArray<ColumnGraphNodeAction>,
  /**
   * Called with the nodes picked, in the order they were picked, whenever they change. With it a wider
   * selection no longer asks the caller to let go of `current`: the caller shows the details of one of
   * the picked nodes, which it names in `current`, and the selection stays as it is.
   */
  onPick?: (nodeIds: ReadonlyArray<string>) => void,
}

/** Screen pixels between the node a drawn link would end on and the ring announcing it. */
const DRAFT_RING_GAP_PX = 4;

export interface ColumnGraphReading {
  id: string,
  label: string,
  nodeIds: ReadonlyArray<string>,
}

/** What a caller tells the forces of a dense drawing about its nodes. */
export interface DenseForces<N extends ColumnGraphNode> {
  /** Nodes with the same group are drawn towards each other. */
  group?: (node: PlacedNode<N>) => string | undefined,
}

export interface ColumnGraphNode {
  id: string,
  /** The column, left to right from 0. */
  level: number,
  /** Pins the node at this height, in graph units, instead of leaving it to the forces. */
  pinnedY?: number,
  /** Pins the node at this abscissa in place of its column's, for a layout that is not read in columns. */
  pinnedX?: number,
  /**
   * In a free layout, the circle about the origin the node is drawn back to in place of its column,
   * for a layout read outwards from a centre.
   */
  ringRadius?: number,
  /** In a free layout, holds the node at its pinned point, which the forces move the others round. */
  isFixed?: boolean,
  /**
   * A node new to the drawing starts where this one is drawn, so the reader sees it come out of the
   * node it was expanded from rather than appear in its column.
   */
  bornNear?: string,
}

/**
 * `columns` pins each node in its column. `free` places it there, or at its pinned point, and then
 * leaves it to the forces: the reader drags a node, which stays where it is dropped, and the rest
 * moves around it. `layered` pins each node where `layeredLayout` places it in its column, the same
 * picture for the same graph, and a dragged node stays where it is dropped.
 */
export type ColumnGraphLayout = 'columns' | 'free' | 'layered';

export interface ColumnGraphLink {
  id: string,
  source: string,
  target: string,
}

export type PlacedNode<N extends ColumnGraphNode> = N & { x?: number, y?: number, vx?: number, vy?: number, fx?: number, fy?: number };

/** How the reader draws a link from a node to another: a right-button drag, or a left one in edit mode. */
export interface ColumnGraphLinkDrawing<N extends ColumnGraphNode> {
  canStartAt: (node: PlacedNode<N>) => boolean,
  canEndAt: (from: PlacedNode<N>, to: PlacedNode<N>) => boolean,
  onDraw: (fromId: string, toId: string) => void,
  /** The edit mode toggle's name, and what the canvas says while it is on. */
  editLabel: string,
  editHint: string,
}

interface PlacedLink<N extends ColumnGraphNode, L extends ColumnGraphLink> {
  id: string,
  source: string | PlacedNode<N>,
  target: string | PlacedNode<N>,
  link: L,
}

interface DrawnLink<L extends ColumnGraphLink> {
  link: L,
  /**
   * `null` while an end is not placed yet, or when the two ends are too close for a line between them.
   * The middle segment of a route, where its name goes.
   */
  curve: Curve | null,
  route?: LinkRoute,
}

/** What the overlay painter reads: the placed nodes, each link along its curve, and the screen's own frame. */
export interface ColumnGraphView<N extends ColumnGraphNode, L extends ColumnGraphLink> {
  nodes: ReadonlyArray<PlacedNode<N>>,
  links: ReadonlyArray<DrawnLink<L>>,
  screenToGraph: (x: number, y: number) => Point,
  /** The node whose card is open, else the one the keyboard is on. */
  hoveredNodeId: string | null,
  /** Whether the node or link of this id is among `fadedIds`. */
  isFaded: (id: string) => boolean,
  /** Whether the selection, with nothing hovered, leaves the node or link of this id out of what it lights: its name is faded as its ink is. */
  isOutsideSelection: (id: string) => boolean,
  /** The canvas in graph units, `null` where the drawing is not on a canvas of its own, as in an exported image. */
  bounds: { left: number, top: number, right: number, bottom: number } | null,
  /** The panels laid over the canvas, in graph units, that a name must not run under: read per paint, absent where the drawing has none. */
  covered?: () => Array<Extent>,
  /** The nodes a focus is centred on, empty out of one: a painter of names gives them the first claim. */
  centreIds: ReadonlySet<string>,
  /** The caption lines worth drawing at this zoom, fewer on a crowded graph. */
  labels: LabelDetail,
  /** Called with each name the painter paints, so that a click on it acts on its node. */
  reportCaption: (nodeId: string, box: Box) => void,
  /** Called with each name the painter paints that a click does not reach, so that no link label is laid over it. */
  reportName: (box: Box) => void,
}

/** The half of a link drawn as two mirrored curves that a curve stands for: the one running from its source, or the one back. */
export type LinkDirection = 'forward' | 'backward';

/** What a link says on its line. */
export interface ColumnGraphLinkLabel {
  text: string,
  /** The link lies on a path the reader follows, which ranks its label above the others. */
  onPath?: boolean,
  /** Where the link carries a head: at its start only by default, at both ends for a link standing for two. */
  heads?: 'start' | 'both',
}

/**
 * Where the nodes of a free or layered layout were pinned, kept outside the page: the graph waits for it before
 * its first paint, pins each saved node at its place, saves the held nodes after a drop or a pin and
 * resets them on release, and takes a change made elsewhere as it arrives.
 */
export interface ColumnGraphArrangement {
  /** Names the graph, and its view and hidden nodes in this browser when the graph has no `viewKey`. */
  key: string,
  /** `undefined` while it loads. */
  positions: ReadonlyArray<SavedNodePosition> | undefined,
  onSave: (positions: ReadonlyArray<SavedNodePosition>) => void,
  onReset: () => void,
}

/** A box painted over the drawing that selects a link when clicked. */
export interface ColumnGraphLinkTarget {
  linkId: string,
  box: Box,
}

interface ColumnGraphProps<N extends ColumnGraphNode, L extends ColumnGraphLink> {
  /** Their identity is the drawing's: a new array with the same signatures keeps everything as drawn. */
  nodes: Array<N>,
  links: Array<L>,
  /**
   * Everything the painters read from the node objects, not the shape alone: a change repaints with
   * each node kept where it was, while a change of the ids lays the graph out again.
   */
  signature: string,
  /** The signature whose change lays the graph out again; the node and link ids by default. */
  shapeSignature?: string,
  /** Graph units two nodes of one column are kept apart by. */
  columnGap: number,
  layout?: ColumnGraphLayout,
  /** How far a node's ink reaches from its centre, which is where a line touching it stops and a click on it lands. */
  nodeReach: (node: PlacedNode<N>) => number,
  /**
   * Screen pixels from its centre a node can be hit at, at any zoom, when it is drawn smaller: the hit
   * area only, never the drawing. None by default, so a node is hit within `nodeReach`.
   */
  minNodeHitPx?: (node: PlacedNode<N>) => number,
  /**
   * In a free layout, how far a node keeps the next one, in graph units at every zoom: `nodeReach`
   * by default, which must then not grow as the view zooms out, or the collision would push the
   * drawing apart and the fit zoom out again.
   */
  nodeFootprint?: (node: PlacedNode<N>) => number,
  /**
   * In a free layout, the box about a node's centre its ink and its name fill, in graph units at every
   * zoom, in place of the disc of `nodeFootprint`: a name much wider than tall keeps the next node
   * clear of it without pushing a column apart by its width.
   */
  nodeBox?: (node: PlacedNode<N>) => { halfWidth: number, halfHeight: number },
  /**
   * What the fit keeps in sight of a node, where its name is not drawn centred under it and the
   * layout needs no box of its own: a box about the node's centre, in graph units at the text scale.
   */
  fitBox?: (node: PlacedNode<N>) => { halfWidth: number, halfHeight: number },
  /**
   * `fitBox` for the fit of the whole drawing, where the painter cuts a name to the room the canvas
   * leaves it: a drawing much wider than its names would otherwise be fitted small to keep them whole.
   */
  overviewBox?: (node: PlacedNode<N>) => { halfWidth: number, halfHeight: number },
  /**
   * Keeps the view where the first frame put it when only the canvas changes size: the nodes are
   * pinned, so a resize moving the drawing under the pointer would only make a click miss. A new
   * drawing or a recentre frames again.
   */
  holdsFrame?: boolean,
  /**
   * Graph units a node's caption runs under its ink, where a node draws more than a name and a type
   * line: the fit keeps that much room under it. Ignored for a node with a `nodeBox`.
   */
  captionDepth?: (node: PlacedNode<N>) => number,
  /**
   * Tunes the forces of a free layout for a drawing too dense for the plain ones: a node keeps clear
   * of the next one's name and not only its own ink, and the groups below shape the drawing. Ignored
   * by a layout with rings.
   */
  denseForces?: DenseForces<N>,
  /** What a node is called, for the text that names the ends of a link; the name of its menu when left out. */
  nodeName?: (node: PlacedNode<N>) => string,
  /** `labels` says which lines of its caption are worth drawing at this zoom, fewer on a crowded graph. */
  paintNode: (node: PlacedNode<N>, ctx: CanvasRenderingContext2D, globalScale: number, hoveredNodeId: string | null, labels: LabelDetail) => void,
  /**
   * `curve` is the middle segment of `route` when the layered layout routes the link in several. With a
   * `direction`, the link is one of the two curves of a `mirroredLink` and `curve` runs from its own start.
   * `pointed` is the link under the pointer, which is drawn wider and at full opacity.
   */
  paintLink: (link: L, curve: Curve, ctx: CanvasRenderingContext2D, globalScale: number, hoveredNodeId: string | null, route?: LinkRoute, direction?: LinkDirection, pointed?: boolean) => void,
  /**
   * What a link says along its line, `null` for nothing. Placed and painted by the graph after the nodes:
   * by priority (selected, on a path, pointed at), at the middle, then a third, then two thirds, and left
   * out where it would cover a node, a name or a label already placed unless it has some priority.
   * Called once for each of the two curves of a `mirroredLink`, with the `direction` of the one, and the
   * node whose card is open, which dims the links it does not touch. The link under the pointer is
   * `pointed`: its label is never dimmed away.
   */
  linkLabel?: (link: L, direction: LinkDirection | undefined, hoveredNodeId: string | null, pointed?: boolean) => ColumnGraphLinkLabel | null,
  /** A link standing for two opposite ones, drawn in a straight layout as two mirrored curves, one per direction. */
  mirroredLink?: (link: L) => boolean,
  /** Painted before the links, in graph units: what the drawing stands on, such as rings. */
  paintUnderlay?: (ctx: CanvasRenderingContext2D, globalScale: number) => void,
  /** Painted after the nodes; returns the boxes a click on selects their link. */
  paintOverlay?: (ctx: CanvasRenderingContext2D, globalScale: number, view: ColumnGraphView<N, L>) => Array<ColumnGraphLinkTarget>,
  /** Whether a click near the link's curve selects it: every link when left out and `onLinkClick` is given. */
  isSelectableLink?: (link: L) => boolean,
  /**
   * Nodes and links a filter leaves out that stay in the drawing, so nothing moves when the filter
   * changes: painted at `fadedAlpha()` of their ink, and out of reach of the pointer. A painter sets its
   * opacity relative to the one it is handed (`ctx.globalAlpha *= …`), or the fade is lost.
   */
  fadedIds?: ReadonlySet<string>,
  /**
   * The ring under the node the pointer is on, in the node's own colour, `corner` its roundness when
   * it is a square and `null` when it is a disc. `null` leaves the node without one.
   */
  nodeHalo?: (node: PlacedNode<N>) => { color: string, corner: number | null } | null,
  /** Whether the pointer over the node shows it can be clicked and hovers it; every node by default. */
  isInteractiveNode?: (node: PlacedNode<N>) => boolean,
  /** `undefined` for a click on the background. */
  onNodeClick: (node: PlacedNode<N> | undefined) => void,
  /** The second click of a double-click on a node is then not handed to `onNodeClick`. */
  onNodeDoubleClick?: (node: PlacedNode<N>) => void,
  onLinkClick?: (link: L) => void,
  /**
   * The card beside a node the pointer rests on, `null` for none. While it is open, its node is the one
   * the painters are handed as hovered, whether the caller gives a card or not. With none open, the
   * node the keyboard is on is.
   */
  nodeCard?: (node: PlacedNode<N>) => ReactNode,
  /**
   * Opened by a right click on the node, a Control click on macOS, or the context-menu key and
   * Shift+F10 on its accessible item (see `columnGraphNodeItem`). The menu adds copying the name and,
   * in a free layout, pinning the node; `null` leaves the node without a menu.
   */
  nodeMenu?: (node: PlacedNode<N>) => ColumnGraphNodeMenu | null,
  /** The caller's actions on a link, which the menu of a right click on it lists after showing its details. */
  linkMenu?: (link: L) => ReadonlyArray<ColumnGraphNodeAction>,
  /** A node selected from outside the canvas, which the view follows when it is out of sight. */
  followedNodeId?: string | null,
  /**
   * Nodes the view brings into sight, clear of `rightInset`, whenever the list changes and any of them
   * is out of that area, zooming out to `FRAMING_ZOOM_OUT` of its zoom at most: past that the names
   * would go, so a list that would need more keeps the zoom and is centred on its first node.
   */
  framedNodeIds?: ReadonlyArray<string>,
  /** Screen pixels on the right something laid over the canvas covers, a side panel: given the canvas width when its own width decides. */
  rightInset?: number | ((canvasWidth: number) => number),
  /**
   * Names the reader's own view: one they zoomed or panned stays across a new layout, and a graph
   * mounted again with the same key opens on it instead of fitting the drawing.
   */
  viewKey?: string,
  /**
   * Names this graph among the others of its page: its display choices (the legend and its folded
   * sections, the columns), its view and hidden nodes in this browser and what `keepsStateAs` keeps
   * for a return are its own. Left out, the display choices follow the reader from one graph to the next.
   */
  instanceKey?: string,
  /** Bumped by the caller; every new value refits the view to the whole drawing. */
  fitSignal: number,
  /** Read in a free or layered layout only. */
  arrangement?: ColumnGraphArrangement,
  isFullScreen: boolean,
  onToggleFullScreen: () => void,
  /** Left out when the container sizes the graph itself, which is what full screen does. */
  height?: number,
  /**
   * The node the page is about: the engine rings it, the same grey on every graph, and reaches it
   * from the toolbar, since the layout can put it anywhere.
   */
  markedNodeId?: string,
  toolbar?: ColumnGraphToolbarSlots,
  /**
   * The furthest the view zooms out, the fit included, `MIN_ZOOM` by default: lower it only for a
   * graph whose labels do not run into each other that far out.
   */
  minZoom?: number,
  centreOnMarkedLabel?: string,
  /**
   * What the canvas draws, said in words. A canvas has no nodes to focus and no relations to announce,
   * so the same actions are offered from a list that only a keyboard or a reader reaches.
   */
  accessibleLabel: string,
  accessibleItems: ReactNode,
  /**
   * Left out, the graph selects one element at a time through its caller. Hidden nodes are kept for
   * the session of the tab under `viewKey`, else under the page and `accessibleLabel`.
   */
  selection?: ColumnGraphSelection<N>,
  /** Left out where the reader cannot write links, which leaves the gesture and the edit mode off. */
  linkDrawing?: ColumnGraphLinkDrawing<N>,
  /**
   * Bumped by the caller before a change it wants drawn without moving a node already placed: the
   * next change of a free layout holds every node that stays where it is until its animation ends.
   */
  holdPlacesSignal?: number,
  /**
   * Offers to export the whole drawing as a PNG, every node and link as painted, with the title,
   * the totals and the legend this returns, read only when the reader asks.
   */
  imageCaption?: () => GraphImageCaption,
  /**
   * Offered on the chip of a focus, with the ids of the nodes it centres on, for a surface that can
   * draw what falls if they fail. Left out, the chip offers nothing but leaving.
   */
  focusHops?: ColumnGraphFocusHopsProps,
  /**
   * Nodes the graph is centred on once the drawing stands and again after each new drawing, until the
   * reader leaves the focus: a page about one node opens on it.
   */
  focusOn?: ReadonlyArray<string>,
  /**
   * How much each node weighs in a free layout, from 0 to 1: a heavier node pushes harder, keeps more
   * room and is drawn to the centre, so the lighter ones settle around it. Left out, every node weighs
   * the same, as without it.
   */
  nodeWeight?: (node: N) => number,
  /**
   * The nodes a graph built by walking links starts from: hiding a node also hides what no longer
   * hangs on them, one undo step for all. A focus walks from its centres, so they stand for these
   * meanwhile.
   */
  hideRoots?: ReadonlyArray<string>,
  /**
   * Which nodes a graph without `hideRoots` drew from its query, the others standing there as their
   * counterparts: hiding a node also hides the counterparts no drawn node of the query still reaches,
   * one undo step for all. A node of the query only leaves when hidden itself. Left out, hiding takes
   * the node alone.
   */
  fromQuery?: (node: N) => boolean,
  /**
   * Names this graph for a return to it: the nodes it was centred on and the ones picked when it
   * unmounts are put back when a graph with the same key mounts again.
   */
  keepsStateAs?: string,
  status?: ColumnGraphStatus,
  /** Whether a layered drawing sets apart the links that close a loop, on a lane of their own with a tag: off, they are drawn as any other link. */
  showsLoops?: boolean,
}

/** Left out, the depth is the graph's own and the choices read "1 · 2 · 3 · All". */
export interface ColumnGraphFocusHopsProps {
  value?: FocusHops,
  onChange?: (hops: FocusHops) => void,
  options?: ReadonlyArray<FocusHopsOption> | ((centreIds: ReadonlyArray<string>) => ReadonlyArray<FocusHopsOption>),
  /** Nodes that are a stop on the way, not a link, such as a group between a requirement and its assets. */
  passesThrough?: (nodeId: string) => boolean,
  /**
   * Told the focus on screen whenever its centres or its depth change, `null` once it ends. `dropped`
   * tells a `null` the drawing ended (a new layout, a graph with no focus yet) from one the reader asked for.
   */
  onFocusChange?: (focus: FocusScope | null, dropped?: boolean) => void,
  /**
   * The nodes a surface that keeps the focus in the address says it is centred on, none when it is not.
   * The graph follows each change of it, not the focus it holds: its own focus is reported through
   * `onFocusChange`, and the surface writes it back. A surface leaving it out keeps the focus to the graph.
   */
  centres?: ReadonlyArray<string>,
}

/** What react-kapsule's imperative handle exposes, spelled as the library's own `ref` prop types it. */
type GraphHandle<N extends ColumnGraphNode, L extends ColumnGraphLink> =
  ForceGraphMethods<NodeObject<PlacedNode<N>>, LinkObject<PlacedNode<N>, PlacedLink<N, L>>>;

/** The node whose card is open, and the pointer it opened under, in the canvas's own pixels. */
interface OpenCard {
  id: string,
  x: number,
  y: number,
}

interface HoverTimers {
  open: ReturnType<typeof setTimeout> | undefined,
  close: ReturnType<typeof setTimeout> | undefined,
  /** The node the open timer runs for, so moving over it does not start the delay again. */
  pendingId: string | null,
}

const stopHoverTimers = (timers: HoverTimers): void => {
  clearTimeout(timers.open);
  clearTimeout(timers.close);
  timers.open = undefined;
  timers.close = undefined;
  timers.pendingId = null;
};

type CanvasHit<N extends ColumnGraphNode, L extends ColumnGraphLink> = { kind: 'node', node: PlacedNode<N> } | { kind: 'link', link: L };

interface KeptView {
  zoom: number,
  centre: Point,
  /** The digest of the nodes drawn when the view was made, which only that drawing is shown it again for. */
  nodes: string,
}

const KEPT_VIEW_PREFIX = 'graph-view:';

/** In the browser's storage, so the reader finds the view they made on their return to the graph. */
const readKeptView = (key: string, nodesDigest: string): KeptView | undefined => {
  try {
    const stored = localStorage.getItem(KEPT_VIEW_PREFIX + key);
    const parsed: unknown = stored === null ? null : JSON.parse(stored);
    if (typeof parsed !== 'object' || parsed === null || !('zoom' in parsed) || !('centre' in parsed) || !('nodes' in parsed)) {
      return undefined;
    }
    const { zoom, centre, nodes } = parsed;
    if (typeof zoom !== 'number' || typeof nodes !== 'string' || typeof centre !== 'object' || centre === null || !('x' in centre) || !('y' in centre)) {
      return undefined;
    }
    const { x, y } = centre;
    return typeof x === 'number' && typeof y === 'number' && keptViewApplies(nodes, nodesDigest) ? { zoom, centre: { x, y }, nodes } : undefined;
  } catch {
    return undefined;
  }
};

const writeKeptView = (key: string, view: KeptView | undefined): void => {
  try {
    if (view === undefined) {
      localStorage.removeItem(KEPT_VIEW_PREFIX + key);
    } else {
      localStorage.setItem(KEPT_VIEW_PREFIX + key, JSON.stringify(view));
    }
  } catch {
    // A storage the browser refuses leaves the view to the framing on the next visit.
  }
};

const clampZoom = (zoom: number, minZoom: number): number => Math.min(MAX_ZOOM, Math.max(minZoom, zoom));

/**
 * The engine paints only while something moves: a change it cannot see, an overlay or a pin mark,
 * asks for a frame by setting the zoom it already has, the one call of its API that does.
 */
const repaint = (graph: Pick<ForceGraphMethods, 'zoom'>): void => {
  graph.zoom(graph.zoom());
};

const applyFrame = (graph: Pick<ForceGraphMethods, 'zoom' | 'centerAt'>, frame: Frame, ms: number): void => {
  graph.zoom(frame.zoom, ms);
  graph.centerAt(frame.x, frame.y, ms);
};

/** Where an element laid over the canvas stands, in the canvas's own pixels. */
const rectWithin = (element: HTMLElement | null, container: HTMLElement): Array<ScreenRect> => {
  if (element === null) {
    return [];
  }
  const outer = container.getBoundingClientRect();
  const inner = element.getBoundingClientRect();
  return [{ left: inner.left - outer.left, top: inner.top - outer.top, right: inner.right - outer.left, bottom: inner.bottom - outer.top }];
};

const idsSignature = (nodes: ReadonlyArray<ColumnGraphNode>, links: ReadonlyArray<ColumnGraphLink>): string =>
  `${nodes.map((node) => node.id).sort().join()}|${links.map((link) => link.id).sort().join()}`;

const columnX = (level: number, lastColumn: number): number => (level - lastColumn / 2) * LEVEL_DISTANCE;

const linkEndId = <N extends ColumnGraphNode>(end: string | PlacedNode<N>): string => (typeof end === 'string' ? end : end.id);

interface Measures<N extends ColumnGraphNode> {
  nodeBox?: (node: PlacedNode<N>) => { halfWidth: number, halfHeight: number },
  reach: (node: PlacedNode<N>) => number,
}

/** How far a node and its name reach above and below its centre, for the layered layout to keep two of a column apart. */
const halfHeightBy = <N extends ColumnGraphNode>(measures: Measures<N>) => (node: PlacedNode<N>): number =>
  measures.nodeBox?.(node).halfHeight ?? measures.reach(node) + CAPTION_REACH;

/** The layered drawing of the graph, in the columns the free layout uses, so a switch between the two keeps them. */
const layOutInLayers = <N extends ColumnGraphNode>(
  nodes: ReadonlyArray<N>,
  links: ReadonlyArray<{ id: string, source: string | PlacedNode<N>, target: string | PlacedNode<N> }>,
  halfHeight: (node: N) => number,
  columnGap: number,
): LayeredLayout => {
  const lastColumn = Math.max(0, ...nodes.map((node) => node.level));
  return layeredLayout(
    nodes.map((node) => ({ id: node.id, level: node.level, halfHeight: halfHeight(node) })),
    links.map((link) => ({ id: link.id, source: linkEndId(link.source), target: linkEndId(link.target) })),
    { columnX: (level) => columnX(level, lastColumn), gap: columnGap },
  );
};

/**
 * Columns mode pins each node to its column rather than leaving it to force-graph's DAG mode, which
 * lays a cycle out nowhere: the columns come with the nodes.
 *
 * A free layout starts each new node at its pinned point, else in its column, and a node that stays
 * keeps where it is drawn, so the reader keeps their bearings: a home its caller moved draws it there
 * through the forces only. A node the reader dropped keeps its place whatever the change.
 */
export const toGraphData = <N extends ColumnGraphNode, L extends ColumnGraphLink>(
  nodes: ReadonlyArray<N>,
  links: ReadonlyArray<L>,
  settled: ReadonlyArray<PlacedNode<N>>,
  layout: ColumnGraphLayout,
  options: { columnGap: number, heldIds: ReadonlySet<string>, targets?: ReadonlyMap<string, Point>, stillIds?: ReadonlySet<string> },
) => {
  const placed = new Map(settled.map((node) => [node.id, node]));
  const lastColumn = Math.max(0, ...nodes.map((node) => node.level));
  const rankInColumn = new Map<string, number>();
  const columnSizes = new Map<number, number>();
  for (const node of nodes) {
    rankInColumn.set(node.id, columnSizes.get(node.level) ?? 0);
    columnSizes.set(node.level, (columnSizes.get(node.level) ?? 0) + 1);
  }
  const bornSoFar = new Map<string, number>();
  const bornPoint = (node: N): Point | null => {
    const parent = node.bornNear === undefined ? undefined : placed.get(node.bornNear);
    if (node.bornNear === undefined || parent?.x === undefined || parent.y === undefined) {
      return null;
    }
    const rank = bornSoFar.get(node.bornNear) ?? 0;
    bornSoFar.set(node.bornNear, rank + 1);
    const radius = BORN_NEAR_RADIUS + rank * BORN_NEAR_STEP;
    return { x: parent.x + radius * Math.cos(rank * BORN_NEAR_ANGLE), y: parent.y + radius * Math.sin(rank * BORN_NEAR_ANGLE) };
  };
  return {
    nodes: nodes.map((node): PlacedNode<N> => {
      const previous = placed.get(node.id);
      if (layout === 'columns') {
        const fx = node.pinnedX ?? columnX(node.level, lastColumn);
        const pinned = node.pinnedY === undefined ? { fx } : { fx, fy: node.pinnedY };
        return previous === undefined ? { ...node, ...pinned } : { ...node, ...pinned, x: previous.x, y: previous.y };
      }
      const fixed = node.isFixed === true && !options.heldIds.has(node.id) && node.pinnedX !== undefined && node.pinnedY !== undefined
        ? { x: node.pinnedX, y: node.pinnedY, fx: node.pinnedX, fy: node.pinnedY }
        : null;
      if (fixed !== null) {
        return { ...node, ...fixed };
      }
      if (previous !== undefined) {
        if (options.heldIds.has(node.id) || layout === 'layered') {
          return { ...node, x: previous.x, y: previous.y, fx: previous.fx, fy: previous.fy };
        }
        return options.stillIds?.has(node.id) === true
          ? { ...node, x: previous.x, y: previous.y, fx: previous.x, fy: previous.y }
          : { ...node, x: previous.x, y: previous.y };
      }
      const born = bornPoint(node);
      const target = options.targets?.get(node.id);
      if (layout === 'layered') {
        const start = born ?? target ?? { x: columnX(node.level, lastColumn), y: 0 };
        return { ...node, x: start.x, y: start.y, fx: start.x, fy: start.y };
      }
      if (born !== null) {
        return { ...node, ...born };
      }
      const rank = rankInColumn.get(node.id) ?? 0;
      const size = columnSizes.get(node.level) ?? 1;
      return {
        ...node,
        x: node.pinnedX ?? columnX(node.level, lastColumn),
        y: node.pinnedY ?? (rank - (size - 1) / 2) * options.columnGap,
      };
    }),
    links: links.map((link): PlacedLink<N, L> => ({ id: link.id, source: link.source, target: link.target, link })),
  };
};

/**
 * A graph read left to right in columns, on a canvas: the caller places each node in a column and
 * paints nodes, links and what goes over them, and this frames the drawing, spreads each column,
 * resolves clicks and hovers, and carries the zoom controls and the text equivalent.
 */
export const ColumnGraph = <N extends ColumnGraphNode, L extends ColumnGraphLink>({
  nodes: givenNodes,
  links: givenLinks,
  signature: givenSignature,
  shapeSignature: givenShapeSignature,
  columnGap,
  layout: givenLayout,
  nodeReach,
  minNodeHitPx,
  nodeFootprint,
  nodeBox,
  fitBox,
  overviewBox,
  holdsFrame,
  captionDepth,
  denseForces,
  nodeName,
  paintNode,
  paintLink,
  linkLabel,
  mirroredLink,
  paintOverlay,
  paintUnderlay,
  isSelectableLink: givenIsSelectableLink,
  fadedIds,
  isInteractiveNode,
  onNodeClick,
  onNodeDoubleClick,
  onLinkClick,
  nodeCard,
  nodeHalo,
  nodeMenu,
  linkMenu,
  followedNodeId,
  framedNodeIds,
  rightInset: givenRightInset,
  viewKey: givenViewKey,
  instanceKey,
  fitSignal,
  arrangement,
  isFullScreen,
  onToggleFullScreen,
  height,
  markedNodeId,
  toolbar: givenToolbar,
  minZoom,
  centreOnMarkedLabel,
  accessibleLabel,
  accessibleItems,
  imageCaption,
  focusHops,
  focusOn,
  hideRoots,
  fromQuery,
  nodeWeight,
  keepsStateAs: givenKeepsStateAs,
  selection,
  linkDrawing,
  holdPlacesSignal,
  status,
  showsLoops: givenShowsLoops,
}: ColumnGraphProps<N, L>): ReactElement => {
  const { emptyState, failure, refreshing } = status ?? {};
  const isSelectableLink = givenIsSelectableLink ?? (onLinkClick === undefined ? undefined : () => true);
  const keepsStateAs = instanceKey === undefined || givenKeepsStateAs === undefined ? givenKeepsStateAs : `${instanceKey}:${givenKeepsStateAs}`;
  const showsLoops = givenShowsLoops !== false;
  const history = useGraphHistory();
  const latestToolbar = useLatest(givenToolbar);
  const toolbar: ColumnGraphToolbarSlots | undefined = givenToolbar === undefined ? undefined : {
    ...givenToolbar,
    legend: givenToolbar.legend === undefined ? undefined : undoableLegend(givenToolbar.legend, history.record, () => latestToolbar()?.legend),
    filters: givenToolbar.filters === undefined ? undefined : undoableFilters(givenToolbar.filters, history.record, () => latestToolbar()?.filters),
  };
  const sharedViewKey = givenViewKey ?? arrangement?.key;
  const viewKey = instanceKey === undefined || sharedViewKey === undefined ? sharedViewKey : `${instanceKey}:${sharedViewKey}`;
  const pageKey = instanceKey === undefined ? `${window.location.pathname}:${accessibleLabel}` : `${window.location.pathname}:${instanceKey}:${accessibleLabel}`;
  const hiddenKey = selection === undefined ? undefined : (viewKey ?? pageKey);
  const [hidden, setHidden] = useState(() => ({ key: hiddenKey, ids: readHiddenIds(hiddenKey) }));
  const ownHiddenIds = hidden.key === hiddenKey ? hidden.ids : readHiddenIds(hiddenKey);
  if (hidden.key !== hiddenKey) {
    setHidden({ key: hiddenKey, ids: ownHiddenIds });
  }
  const legendHiddenIds = toolbar?.legend?.hiddenIds;
  const hiddenIds = legendHiddenIds === undefined || legendHiddenIds.size === 0 ? ownHiddenIds : new Set([...ownHiddenIds, ...legendHiddenIds]);
  const isPickable = (node: N): boolean => selection?.isSelectable?.(node) ?? true;
  const notHidden = hiddenIds.size === 0 ? givenNodes : givenNodes.filter((node) => !hiddenIds.has(node.id));
  const hiddenCount = givenNodes.length - notHidden.length;
  // The stubs that unfold a level cannot be picked, hence hidden: they belong to hidden nodes and leave nothing to read once every node is.
  const nodes = hiddenCount > 0 && !notHidden.some(isPickable) ? NO_NODES : notHidden;
  const links = hiddenIds.size === 0 ? givenLinks : givenLinks.filter((link) => !hiddenIds.has(link.source) && !hiddenIds.has(link.target));
  const hiddenSuffix = hiddenCount === 0 ? '' : `|hidden:${[...hiddenIds].sort().join()}`;
  const signature = givenSignature + hiddenSuffix;
  const shapeSignature = givenShapeSignature === undefined ? undefined : givenShapeSignature + hiddenSuffix;
  const lowestZoom = minZoom ?? MIN_ZOOM;
  /** Read at each render, so a change of the system setting applies from the next one. */
  const reducedMotion = prefersReducedMotion();
  const zoomMs = reducedMotion ? 0 : ZOOM_MS;
  const containerRef = useRef<HTMLDivElement>(null);
  const graphRef = useRef<GraphHandle<N, L> | undefined>(undefined);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const rightInset = typeof givenRightInset === 'function' ? givenRightInset(size.width) : givenRightInset;
  const { stored: storedLegendVisible, setStored: storeLegendVisible, folded: foldedLegendSections, toggleFolded: toggleLegendSection } = useStoredLegend(instanceKey);
  const legendContent = toolbar?.legend;
  const hasLegend = legendContent !== undefined && legendContent.sections.some((section) => section.rows.length > 0);
  /** What an open side panel covers of the canvas, its margin included, read after each render since the panel is the page's. */
  const [sidePanelPx, setSidePanelPx] = useState(0);
  const measureSidePanel = (): void => {
    const panels = containerRef.current?.parentElement?.querySelectorAll<HTMLElement>('aside[data-column-graph-panel]') ?? [];
    const covered = Math.max(0, ...[...panels].map((panel) => (panel.offsetWidth > 0 ? panel.offsetWidth + SIDE_PANEL_MARGIN_PX : 0)));
    setSidePanelPx((previous) => (previous === covered ? previous : covered));
  };
  useLayoutEffect(measureSidePanel);
  const legendFoldedByPanel = hasLegend && isLegendFoldedByPanel(size.width, Math.max(sidePanelPx, rightInset ?? 0));
  const legendVisible = hasLegend && !legendFoldedByPanel && isLegendVisible(storedLegendVisible, size.width);
  /**
   * Raised while the shortcuts dialog is open and just after: its scroll lock takes the page's
   * scrollbar away and gives it back, a resize the framing would answer by moving the view.
   */
  const sizeFrozenRef = useRef(false);
  const [card, setCard] = useState<OpenCard | null>(null);
  /** The pill of a loop the pointer is on, where it stands in the canvas's own pixels. */
  const [loopHint, setLoopHint] = useState<{ linkId: string, x: number, y: number } | null>(null);
  const hoverTimersRef = useRef<HoverTimers>({ open: undefined, close: undefined, pendingId: null });
  const pointerRef = useRef<Point>({ x: 0, y: 0 });
  /** Raised from a press on the canvas to its release, during which no card opens: a drag or a pan is under way. */
  const pressingRef = useRef(false);
  /** What a press on the canvas started: the drag of a node or the pan of the background, until the release. */
  const gripRef = useRef<'drag' | 'pan' | null>(null);
  /** The node the pointer is on, which wears its halo before any card opens. */
  const [pointedNodeId, setPointedNodeId] = useState<string | null>(null);
  const [pointedLinkId, setPointedLinkId] = useState<string | null>(null);
  const refreshCursorRef = useRef<(clientX: number, clientY: number) => void>(() => undefined);
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardHeight, setCardHeight] = useState(CARD_ESTIMATED_HEIGHT);

  const closeCard = (): void => {
    stopHoverTimers(hoverTimersRef.current);
    setCard(null);
    setLoopHint(null);
  };
  const keepCard = (): void => {
    clearTimeout(hoverTimersRef.current.close);
    hoverTimersRef.current.close = undefined;
  };
  /** Once per leave: a pointer still moving off the node must not put the close off. */
  const leaveCard = (): void => {
    const timers = hoverTimersRef.current;
    clearTimeout(timers.open);
    timers.open = undefined;
    timers.pendingId = null;
    if (timers.close === undefined) {
      timers.close = setTimeout(() => {
        timers.close = undefined;
        setCard(null);
      }, HOVER_CLOSE_MS);
    }
  };
  const restOn = (nodeId: string): void => {
    const timers = hoverTimersRef.current;
    if (card?.id === nodeId) {
      keepCard();
      clearTimeout(timers.open);
      timers.open = undefined;
      timers.pendingId = null;
      return;
    }
    if (timers.pendingId === nodeId) {
      return;
    }
    clearTimeout(timers.open);
    timers.pendingId = nodeId;
    timers.open = setTimeout(() => {
      timers.open = undefined;
      timers.pendingId = null;
      keepCard();
      setCard({ id: nodeId, ...pointerRef.current });
    }, HOVER_OPEN_MS);
  };

  useEffect(() => {
    const timers = hoverTimersRef.current;
    const release = (event: globalThis.PointerEvent): void => {
      pressingRef.current = false;
      if (gripRef.current !== null) {
        gripRef.current = null;
        refreshCursorRef.current(event.clientX, event.clientY);
      }
    };
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    return () => {
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', release, true);
      stopHoverTimers(timers);
    };
  }, []);

  const isCardOpen = card !== null;
  useEffect(() => {
    if (!isCardOpen) {
      return;
    }
    const closeOnEscape = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape') {
        stopHoverTimers(hoverTimersRef.current);
        setCard(null);
      }
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [isCardOpen]);

  useLayoutEffect(() => {
    const measured = cardRef.current?.offsetHeight;
    if (measured !== undefined && measured > 0 && measured !== cardHeight) {
      setCardHeight(measured);
    }
  }, [card, cardHeight]);
  const shape = shapeSignature ?? idsSignature(nodes, links);
  const layout = givenLayout ?? 'columns';
  const isFree = layout === 'free';
  const isLayered = layout === 'layered';
  const draggable = isFree || isLayered;
  const hasRings = nodes.some((node) => node.ringRadius !== undefined);
  const storedInColumns = useGraphInColumns(instanceKey);
  const inColumns = isFree && !hasRings && storedInColumns;
  /** The nodes the reader dropped, which keep their place until released. */
  const heldIdsRef = useRef(new Set<string>());
  /** Bumped to lay the layered drawing out again, which pins and unpins nodes by what the reader holds. */
  const [relayoutSignal, setRelayoutSignal] = useState(0);
  /** Raised by a drag, so the click ending it does not also select the node. */
  const draggedRef = useRef(false);
  /** The arrangement as last applied or saved here, which a save from a narrower view keeps the rest of. */
  const savedRef = useRef<ReadonlyArray<SavedNodePosition>>([]);
  const savedSignatureRef = useRef<string | null>(null);
  /** A drop not sent yet, which an arrangement arriving meanwhile must not undo. */
  const pendingSaveRef = useRef<ReadonlyArray<SavedNodePosition> | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [openMenu, setOpenMenu] = useState<OpenMenu | null>(null);
  const rightPressRef = useRef<{ x: number, y: number, dragged: boolean } | null>(null);
  const openMenuAtPointRef = useRef<(clientX: number, clientY: number) => void>(() => undefined);
  /** What the layered layout measures each node by, read in effects that must not run again on a new callback. */
  const measuresRef = useRef<Measures<N> & { columnGap: number }>({ nodeBox, reach: nodeFootprint ?? nodeReach, columnGap });
  useEffect(() => {
    measuresRef.current = { nodeBox, reach: nodeFootprint ?? nodeReach, columnGap };
  });

  const callerSelection = selection?.current ?? null;
  const [keptOnReturn] = useState(() => peekGraphState(keepsStateAs));
  const [picked, setPicked] = useState<GraphSelection>(() => (
    keptOnReturn !== undefined && keptOnReturn.pickedNodeIds.length > 0
      ? { nodeIds: new Set(keptOnReturn.pickedNodeIds), linkIds: new Set() }
      : selectionOf(callerSelection)
  ));
  const [tool, setTool] = useState<SelectionTool | null>(null);
  /** The two selected nodes whose shortest path is lit, for as long as both stay selected and connected. */
  const [pathEnds, setPathEnds] = useState<readonly [string, string] | null>(null);
  /** The selection a reading made: the rest of the drawing stays faded for as long as it is the one in force. */
  const [fadingSelection, setFadingSelection] = useState<GraphSelection | null>(null);
  /**
   * The caller's own selection, as last mirrored: it becomes the whole selection when it changes, and
   * letting go of it empties the selection only when nothing else was picked with it.
   */
  const [mirrored, setMirrored] = useState<SelectedElement | null>(callerSelection);
  if (!sameElement(mirrored, callerSelection)) {
    setMirrored(callerSelection);
    if (callerSelection !== null) {
      const previewed = selection?.onPick !== undefined && callerSelection.kind === 'node' && picked.nodeIds.has(callerSelection.id);
      if (!previewed) {
        setPicked(selectionOf(callerSelection));
      }
    } else if (mirrored !== null && isOnly(picked, mirrored)) {
      setPicked(EMPTY_SELECTION);
    }
  }
  const drawnPicked = keptIn(picked, new Set(nodes.map((node) => node.id)), new Set(links.map((link) => link.id)));
  const pickedNodeIds = [...drawnPicked.nodeIds];
  const pickedSignature = pickedNodeIds.join('\n');
  const onPickRef = useRef(selection?.onPick);
  useEffect(() => {
    onPickRef.current = selection?.onPick;
  });
  useEffect(() => {
    onPickRef.current?.(pickedSignature === '' ? [] : pickedSignature.split('\n'));
  }, [pickedSignature]);
  /** The element of the accessible list the keyboard is on, which the canvas marks while the list has the focus. */
  const [cursor, setCursor] = useState<SelectedElement | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const searchRef = useRef<ColumnGraphSearchHandle>(null);
  /** The selection the toolbar's search made, which clearing the search takes back only while it is still the one in force. */
  const searchPickRef = useRef<GraphSelection | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  /** The list item that holds the list's one tab stop. */
  const listStopRef = useRef<HTMLElement | null>(null);
  const pointerInsideRef = useRef(false);
  const menuKeyAtRef = useRef(Number.NEGATIVE_INFINITY);
  const [editMode, setEditMode] = useState(false);
  const drawsLinksByHand = linkDrawing !== undefined && editMode;
  /** The nodes a change asked to hold still, let go once its animation ends. */
  const stillIdsRef = useRef<ReadonlySet<string>>(new Set());
  const consumedHoldRef = useRef(holdPlacesSignal);

  useEffect(() => {
    const container = containerRef.current;
    if (container === null) {
      return;
    }
    let frame: number | null = null;
    const measure = (): void => {
      frame = null;
      if (sizeFrozenRef.current) {
        return;
      }
      const measured = { width: container.clientWidth, height: container.clientHeight };
      setSize((previous) => (previous.width === measured.width && previous.height === measured.height ? previous : measured));
    };
    measure();
    const observer = new ResizeObserver(() => {
      if (frame !== null) {
        cancelAnimationFrame(frame);
      }
      frame = requestAnimationFrame(measure);
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      if (frame !== null) {
        cancelAnimationFrame(frame);
      }
    };
  }, []);

  /**
   * State, not a memo: force-graph writes each node's settled position onto these objects, so their
   * identity is the layout, and the React Compiler re-derives a manual memo's dependencies, leaving
   * the component reading an array the simulation is not moving.
   */
  const [graphData, setGraphData] = useState(() => toGraphData(nodes, links, [], layout, {
    columnGap,
    heldIds: new Set<string>(),
    targets: layout === 'layered'
      ? layOutInLayers(nodes, links, halfHeightBy({ nodeBox, reach: nodeFootprint ?? nodeReach }), columnGap).positions
      : undefined,
  }));
  /**
   * Off until the first frame spread and framed a new layout: the frame before it shows the raw
   * warm-up at the previous zoom, and every node would visibly jump to its place.
   */
  const [isRevealed, setIsRevealed] = useState(false);
  /** `isRevealed` for the framing loop, which must not restart when it changes. */
  const revealedRef = useRef(false);
  const builtSignatureRef = useRef(signature);
  const builtShapeRef = useRef(shape);
  useEffect(() => {
    if (builtSignatureRef.current === signature) {
      return;
    }
    const laidOutAgain = builtShapeRef.current !== shape;
    builtSignatureRef.current = signature;
    builtShapeRef.current = shape;
    // A node that stays keeps the place the simulation settled it in, so a rename repaints without
    // throwing the whole drawing back at the reader.
    const present = new Set(nodes.map((node) => node.id));
    const heldIds = new Set([...heldIdsRef.current].filter((id) => present.has(id)));
    // A node a change of depth, filter or hidden set brings back takes the place saved for it.
    const drawnIds = new Set(graphData.nodes.map((node) => node.id));
    const arrivals = new Set(draggable ? savedRef.current.map((position) => position.nodeId).filter((id) => present.has(id) && !drawnIds.has(id)) : []);
    arrivals.forEach((id) => heldIds.add(id));
    heldIdsRef.current = heldIds;
    const relaid = laidOutAgain && layout === 'columns';
    const targets = layout === 'layered' ? layOutInLayers(nodes, links, halfHeightBy(measuresRef.current), columnGap).positions : undefined;
    const holdsStill = isFree && consumedHoldRef.current !== holdPlacesSignal;
    consumedHoldRef.current = holdPlacesSignal;
    const stillIds = holdsStill ? present : new Set<string>();
    stillIdsRef.current = stillIds;
    setGraphData((previous) => {
      const next = toGraphData(nodes, links, relaid ? [] : previous.nodes, layout, { columnGap, heldIds, targets, stillIds });
      pinSaved(next.nodes, savedRef.current, arrivals);
      return next;
    });
    if (relaid) {
      revealedRef.current = false;
      setIsRevealed(false);
    }
  }, [nodes, links, signature, shape, draggable, layout, columnGap, graphData, isFree, holdPlacesSignal]);

  const [focus, setFocus] = useState<FocusState<typeof graphData> | null>(null);
  const focused = focus !== null && focus.data === graphData && focus.layoutName === layout && focus.inColumns === inColumns ? focus : null;
  /** The centres of a focus a new drawing ended, until it starts again on them: the legend keeps sparing them meanwhile. */
  const [staleFocus, setStaleFocus] = useState<{ centreIds: ReadonlyArray<string>, hops: FocusHops, extraIds: ReadonlySet<string> } | null>(null);
  if (focus !== null && focused === null && focus.data !== graphData && focus.layoutName === layout && focus.inColumns === inColumns && staleFocus === null) {
    setStaleFocus({ centreIds: focus.centreIds, hops: focus.hops, extraIds: focus.extraIds });
  }
  if (staleFocus !== null && (focused !== null || !staleFocus.centreIds.some((id) => graphData.nodes.some((node) => node.id === id)))) {
    setStaleFocus(null);
  }
  /** What is on screen: the whole drawing, or the part of it a focus draws. Nothing is hit, framed or listed outside it. */
  const drawnData = focused === null ? graphData : focused.shown;
  const [ownHops, setOwnHops] = useState<FocusHops>(DEFAULT_FOCUS_HOPS);
  const hops = focusHops?.value ?? ownHops;
  const focusOnKey = focusOn === undefined ? '' : focusOn.join('|');
  const leftFocusOnRef = useRef<string | null>(null);
  /** The drawing as it was before the focus, which leaving it puts back exactly. */
  const focusMemoryRef = useRef<FocusMemory | null>(null);
  const focusMoveRef = useRef<{ frame: number, finish: () => void } | null>(null);
  /** Nodes are dragged in a focus whatever the layout, since the focus pins every one of them. */
  const canDrag = draggable || focused !== null;

  /**
   * A focus lasts for the drawing, the layout and the arrangement it was made for. A change of the
   * layout or the arrangement hands the nodes back as they were before, ahead of the glide that
   * follows it: this runs before the effects that glide. A new drawing holds other node objects, which
   * the glide settles from where the focus left them.
   */
  useEffect(() => {
    const remembered = focusMemoryRef.current;
    if (remembered === null || (remembered.data === graphData && remembered.layoutName === layout && remembered.inColumns === inColumns)) {
      return;
    }
    focusMemoryRef.current = null;
    if (focusMoveRef.current !== null) {
      cancelAnimationFrame(focusMoveRef.current.frame);
      focusMoveRef.current = null;
    }
    if (remembered.data === graphData) {
      recallNodes(graphData.nodes, remembered.memory);
    }
    setFocus(null);
  }, [graphData, layout, inColumns]);

  const onSaveRef = useRef(arrangement?.onSave);
  const flushSave = (): void => {
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingSaveRef.current;
    pendingSaveRef.current = null;
    if (pending !== null) {
      onSaveRef.current?.(pending);
    }
  };
  /** Before `onSaveRef` moves on, so a drop on the graph left goes to that graph's own save. */
  const arrangedKeyRef = useRef(arrangement?.key);
  useEffect(() => {
    if (arrangedKeyRef.current === arrangement?.key) {
      return;
    }
    arrangedKeyRef.current = arrangement?.key;
    flushSave();
    savedRef.current = [];
    savedSignatureRef.current = null;
  });
  useEffect(() => {
    onSaveRef.current = arrangement?.onSave;
  });
  const [isArranged, setIsArranged] = useState(false);
  const awaitingArrangement = draggable && arrangement !== undefined && !isArranged;
  const incoming = draggable ? arrangement?.positions : undefined;
  const incomingSignature = incoming === undefined ? null : positionsSignature(incoming);
  useEffect(() => {
    if (incoming === undefined || incomingSignature === savedSignatureRef.current || pendingSaveRef.current !== null) {
      return;
    }
    const isFirst = savedSignatureRef.current === null;
    savedRef.current = incoming;
    savedSignatureRef.current = incomingSignature;
    const savedIds = new Set(incoming.map((position) => position.nodeId));
    letGo(graphData.nodes, new Set([...heldIdsRef.current].filter((id) => !savedIds.has(id))));
    const pinned = pinSaved(graphData.nodes, incoming);
    heldIdsRef.current = pinned;
    if (isFirst) {
      placeBesideSavedNeighbours(graphData.nodes, graphData.links, pinned);
      setIsArranged(true);
    }
    graphRef.current?.d3ReheatSimulation();
  }, [incoming, incomingSignature, graphData]);

  useEffect(() => () => flushSave(), []);

  const saveArrangement = (): void => {
    if (!draggable || arrangement === undefined) {
      return;
    }
    const positions = arrangementToSave(graphData.nodes, heldIdsRef.current, savedRef.current);
    savedRef.current = positions;
    savedSignatureRef.current = positionsSignature(positions);
    pendingSaveRef.current = positions;
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = setTimeout(flushSave, ARRANGEMENT_SAVE_DELAY_MS);
  };

  /**
   * Read by the forces at each tick, which are registered once and would otherwise keep the props of
   * the render that registered them.
   */
  const footprint = nodeFootprint ?? nodeReach;
  const nameOf = (node: PlacedNode<N>): string => nodeName?.(node) ?? nodeMenu?.(node)?.name ?? '';
  const namesOf = (ids: ReadonlySet<string>): string => {
    const [onlyId] = ids;
    const only = ids.size === 1 ? graphData.nodes.find((node) => node.id === onlyId) : undefined;
    const name = only === undefined ? '' : nameOf(only);
    return name === '' ? plural(ids.size, { one: '# node', other: '# nodes' }) : name;
  };
  const namesOfRef = useRef(namesOf);
  useEffect(() => {
    namesOfRef.current = namesOf;
  });
  const pickLabel = (next: GraphSelection): string => {
    const count = selectionSize(next);
    if (count === 0) {
      return t`clear the selection`;
    }
    const names = namesOf(next.nodeIds);
    return next.linkIds.size === 0 ? t`select ${names}` : plural(count, { one: 'select # element', other: 'select # elements' });
  };
  /** Changes with the weights the reader chose, which the forces then settle again from where the nodes stand. */
  const weightKey = nodeWeight === undefined ? '' : nodes.map((node) => Math.round(nodeWeight(node) * 100)).join(',');
  const forceSettingsRef = useRef({ isFree, inColumns, lastColumn: 0, columnGap, footprint, nodeBox, dense: denseForces, captionDepth, nameOf, weight: nodeWeight });
  const lastColumn = Math.max(0, ...nodes.map((node) => node.level));
  useEffect(() => {
    forceSettingsRef.current = { isFree, inColumns, lastColumn, columnGap, footprint, nodeBox, dense: denseForces, captionDepth, nameOf, weight: nodeWeight };
  });

  /** Raised by a zoom of the reader's, which the framing loop would otherwise undo every frame. */
  const zoomedByHandRef = useRef(false);
  /**
   * Raised by a zoom or a pan of the reader's own and lowered by a fit, unlike `zoomedByHandRef`,
   * which a click and the framing of a node raise too.
   */
  const nodesDigest = nodeSetDigest(nodes.map((node) => node.id));
  const viewByHandRef = useRef(viewKey !== undefined && readKeptView(viewKey, nodesDigest) !== undefined);
  /** Where a press that may become a pan started; `null` for a press on a node a free layout drags instead. */
  const pressRef = useRef<Point | null>(null);
  const restoredViewRef = useRef(viewKey === undefined ? undefined : readKeptView(viewKey, nodesDigest));
  const framedRef = useRef<{ graphData: typeof graphData | null, fitSignal: number, size: typeof size | null }>({ graphData: null, fitSignal, size: null });
  /** Raised once a frame was applied to a measured canvas, which `holdsFrame` keeps through a resize. */
  const frameAppliedRef = useRef(false);
  /**
   * Raised by any press, wheel or key of the reader's on the canvas, and lowered by each framing that
   * starts: a framing still running then stops, so the view never moves under the pointer.
   */
  const framingStoppedRef = useRef(false);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const isFullScreenRef = useRef(isFullScreen);
  const onToggleFullScreenRef = useRef(onToggleFullScreen);
  useEffect(() => {
    isFullScreenRef.current = isFullScreen;
    onToggleFullScreenRef.current = onToggleFullScreen;
  });
  /** Whether the browser's own full screen was asked by this graph, so leaving it is this graph's to ask for. */
  const ownsDocumentFullScreenRef = useRef(false);

  /**
   * The view showing every node whole, its name included, clear of the panels laid over the canvas
   * and of the insets, with the nodes at `at` where it gives them. Read by the framing loops, which
   * outlive the render that started them.
   */
  const frameRef = useRef<(at?: ReadonlyMap<string, Point>) => Frame | null>(() => null);
  /** The lanes the loops of a layered drawing run along, which a fit keeps whole with their tags. */
  const loopBoxesRef = useRef<() => Array<FitBox>>(() => []);
  /** The node whose name is lifted over the others, which a fit keeps whole as it keeps the rest of the drawing. */
  const emphasisedId = callerSelection?.kind === 'node' ? callerSelection.id : null;
  /** What covers the canvas: the panels the page lays over it and the insets. */
  const panelsOver = (container: HTMLElement): Array<ScreenRect> => [
    ...[...(container.parentElement?.querySelectorAll<HTMLElement>('[data-column-graph-panel]') ?? [])].flatMap((panel) => rectWithin(panel, container)),
    ...((rightInset ?? 0) > 0 ? [{ left: size.width - (rightInset ?? 0), top: 0, right: size.width, bottom: size.height }] : []),
  ];
  /** The box a node takes in a fit, its name included, with the node at `at` where it is given. */
  const fitBoxFor = (node: PlacedNode<N>, at?: Point, mode: 'whole' | 'frame' | 'follow' = 'frame'): FitBox => {
    const { x, y } = at ?? { x: node.x ?? 0, y: node.y ?? 0 };
    // `fitBox` reserves the room names are drawn in on one side only, which a click's follow need not.
    const own = mode === 'whole' ? overviewBox ?? fitBox ?? nodeBox : (mode === 'follow' ? nodeBox : fitBox ?? nodeBox);
    // With no box of its caller's, the name is taken as the widest one drawn, under the node.
    const box = fitBoxOf({ x, y }, nodeReach(node), own?.(node), MAX_LABEL_WIDTH, captionDepth?.(node) ?? CAPTION_ALLOWANCE);
    // A node framed on its own is the one selected, whose name is lifted and takes a pill.
    return mode === 'whole' ? box : { ...box, halfWidth: box.halfWidth * EMPHASISED_NAME_WIDTH_FACTOR + NAME_PILL_ALLOWANCE };
  };
  /**
   * The closest view on `node` and its name that stays whole in the room the panels leave: at the zoom
   * the reader holds, or `LOCATE_ZOOM` if closer, backed off only as far as the name needs.
   */
  const closeFrameOf = (node: PlacedNode<N>, current: number): Frame => {
    const container = containerRef.current;
    const frame = frameBoxes([fitBoxFor(node)], size, container === null ? [] : panelsOver(container), {
      padding: FIT_MARGIN,
      minZoom: lowestZoom,
      maxZoom: clampZoom(Math.max(current, LOCATE_ZOOM), lowestZoom),
      boxScale: textScaleAt,
    });
    return frame ?? { zoom: clampZoom(Math.max(current, LOCATE_ZOOM), lowestZoom), x: node.x ?? 0, y: node.y ?? 0 };
  };
  /** Read by the framing effect, which must not run again for every panel measure the render closes over. */
  const clearRef = useRef({ panels: panelsOver, boxOf: fitBoxFor });
  /** Run once a focus is left: the fit the nodes glide back under cannot keep a selected name clear when the whole drawing does not fit. */
  const followSelectionRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    clearRef.current = { panels: panelsOver, boxOf: fitBoxFor };
  });
  useEffect(() => {
    frameRef.current = (at) => {
      const container = containerRef.current;
      if (container === null) {
        return null;
      }
      const panels = panelsOver(container);
      const boxes = [...drawnData.nodes.map((node): FitBox => fitBoxFor(node, at?.get(node.id), node.id === emphasisedId ? 'frame' : 'whole')), ...loopBoxesRef.current()];
      return frameBoxes(boxes, size, panels, {
        padding: FIT_MARGIN,
        minZoom: lowestZoom,
        maxZoom: MAX_FIT_ZOOM,
        boxScale: textScaleAt,
      });
    };
  });

  /**
   * The wheel is driven here rather than left to d3-zoom, which multiplies a delta by ten when Ctrl
   * is held, reading it as a trackpad pinch: two notches would then cross the whole zoom range. Out
   * of full screen the event is swallowed only while the modifier is held, so without it the wheel
   * keeps its default action and the page scrolls under the cursor.
   */
  useEffect(() => {
    const container = containerRef.current;
    if (container === null) {
      return;
    }
    const zoomOnWheel = (event: WheelEvent): void => {
      framingStoppedRef.current = true;
      if (!isFullScreenRef.current && !event.ctrlKey && !event.metaKey) {
        return;
      }
      event.preventDefault();
      const graph = graphRef.current;
      if (graph === undefined) {
        return;
      }
      zoomedByHandRef.current = true;
      viewByHandRef.current = true;
      restoredViewRef.current = undefined;
      stopHoverTimers(hoverTimersRef.current);
      setCard(null);
      graph.zoom(clampZoom(graph.zoom() * (event.deltaY < 0 ? WHEEL_ZOOM_STEP : 1 / WHEEL_ZOOM_STEP), lowestZoom));
    };
    container.addEventListener('wheel', zoomOnWheel, { passive: false });
    return () => container.removeEventListener('wheel', zoomOnWheel);
  }, [lowestZoom]);

  const isDense = denseForces !== undefined && isFree && !hasRings;
  /**
   * Runs while the engine still has cooldown ticks to burn: a `d3ReheatSimulation` would leave that
   * counter where it was and drive the engine for ever. The measured size is a dependency because the
   * graph mounts only once measured: without it this runs once, on the render before there is
   * anything to tune.
   */
  useEffect(() => {
    const graph = graphRef.current;
    if (graph === undefined) {
      return;
    }
    const endId = (end: string | PlacedNode<N>): string => (typeof end === 'string' ? end : end.id);
    const degree = new Map<string, number>();
    for (const link of graphData.links) {
      for (const id of [endId(link.source), endId(link.target)]) {
        degree.set(id, (degree.get(id) ?? 0) + 1);
      }
    }
    const evenCharge = isFree ? (hasRings ? RING_CHARGE_STRENGTH : FREE_CHARGE_STRENGTH) : CHARGE_STRENGTH;
    const weighs = isFree && !inColumns && weightKey !== '';
    graph.d3Force('charge')?.strength(weighs ? (node: PlacedNode<N>) => evenCharge * (1 + WEIGHT_CHARGE_GAIN * (forceSettingsRef.current.weight?.(node) ?? 0)) : evenCharge);
    const freeDistance = isDense && inColumns ? DENSE_COLUMN_LINK_DISTANCE : FREE_LINK_DISTANCE;
    graph.d3Force('link')?.distance(isFree ? freeDistance : LINK_DISTANCE);
    // d3's own default, which a constant set for another reading would otherwise keep.
    const linkStrength = (link: PlacedLink<N, L>): number => 1 / Math.max(1, Math.min(degree.get(endId(link.source)) ?? 1, degree.get(endId(link.target)) ?? 1));
    const columnStrength = isDense ? DENSE_COLUMN_LINK_STRENGTH : COLUMN_LINK_STRENGTH;
    graph.d3Force('link')?.strength(isFree && hasRings ? RING_LINK_STRENGTH : (isFree && inColumns ? columnStrength : linkStrength));
  }, [graphData, size, isFree, hasRings, inColumns, awaitingArrangement, isDense, weightKey]);

  const weighedRef = useRef(weightKey);
  useEffect(() => {
    if (weighedRef.current === weightKey) {
      return;
    }
    weighedRef.current = weightKey;
    if (isFree && !inColumns) {
      graphRef.current?.d3ReheatSimulation();
    }
  }, [weightKey, isFree, inColumns]);

  /**
   * Each node's column is pinned and its height left to the forces, whose defaults spread a column by
   * a few pixels, so siblings land on top of each other: the columns are spread here, and the view
   * framed, on an animation frame of our own, since `onEngineStop` is one of the props
   * `react-force-graph-2d` does not forward, and a force added through `d3Force` under a name of ours
   * is initialised and then never called. A free layout is settled before its first frame, so it is
   * framed once; a later drawing of it is framed by its glide.
   */
  useEffect(() => {
    const dataChanged = framedRef.current.graphData !== graphData;
    // A resize alone leaves the view where the reader put it: only a new drawing or an explicit
    // recentre hands it back to the framing.
    const reframed = framedRef.current.fitSignal !== fitSignal || (viewKey === undefined && dataChanged);
    const resizedOnly = !dataChanged && framedRef.current.fitSignal === fitSignal && framedRef.current.size !== size;
    framedRef.current = { graphData, fitSignal, size };
    if (holdsFrame === true && resizedOnly && frameAppliedRef.current) {
      return undefined;
    }
    if (reframed) {
      zoomedByHandRef.current = false;
      viewByHandRef.current = false;
      framingStoppedRef.current = false;
      restoredViewRef.current = undefined;
    }
    if (isFree && dataChanged && revealedRef.current) {
      return undefined;
    }
    framingStoppedRef.current = false;
    const linkedIds = new Set(graphData.links.flatMap((link) => [link.source, link.target])
      .map((end) => (typeof end === 'string' ? end : end.id)));
    const framesToFollow = isFree ? 1 : FIT_FRAMES;
    let framesLeft = framesToFollow;
    let frame = 0;
    const follow = (): void => {
      // force-graph runs its warm-up in a deferred digest, which may land after this frame.
      // A free layout gives each node a start of its own, so only the velocity the engine sets on
      // a node tells the warm-up ran, which a pinned node, already where it stays, needs not wait for.
      const enginePending = graphData.nodes.some((node) => node.x === undefined || (isFree && node.vx === undefined && node.fx === undefined));
      if (enginePending) {
        frame = requestAnimationFrame(follow);
        return;
      }
      const isFirstFrame = framesLeft === framesToFollow;
      if (layout === 'columns' && focusMemoryRef.current === null) {
        const passes = isFirstFrame ? FIRST_FRAME_SPACING_PASSES : COLUMN_SPACING_PASSES;
        for (let pass = 0; pass < passes; pass += 1) {
          spreadPeersOnce(graphData.nodes, 'y', columnGap, COLUMN_TOLERANCE, COLUMN_SPACING_STRENGTH);
        }
        if (isFirstFrame) {
          pinUnlinkedBelow(graphData.nodes, linkedIds, columnGap);
        }
      }
      const current = graphRef.current;
      const restored = restoredViewRef.current;
      if (current !== undefined && restored !== undefined) {
        zoomedByHandRef.current = true;
        current.zoom(restored.zoom, 0);
        current.centerAt(restored.centre.x, restored.centre.y, 0);
      }
      const fitted = zoomedByHandRef.current || framingStoppedRef.current ? null : frameRef.current();
      if (current !== undefined && fitted !== null) {
        applyFrame(current, fitted, 0);
        frameAppliedRef.current = size.width > 0 && size.height > 0;
      } else if (current !== undefined && !isFree) {
        repaint(current);
      }
      if (isFirstFrame) {
        revealedRef.current = true;
        setIsRevealed(true);
      }
      framesLeft -= 1;
      if (framesLeft === 0 && stillIdsRef.current.size > 0) {
        letGo(graphData.nodes, new Set([...stillIdsRef.current].filter((id) => !heldIdsRef.current.has(id))));
        stillIdsRef.current = new Set();
      }
      frame = framesLeft > 0 ? requestAnimationFrame(follow) : 0;
    };
    frame = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(frame);
  }, [graphData, fitSignal, size, columnGap, viewKey, isFree, layout, holdsFrame]);

  /** The nodes a glide holds on its way, which it hands back to the forces once over. */
  const glideRef = useRef<{ frame: number, nodes: ReadonlyArray<PlacedNode<N>>, pinned: ReadonlySet<string> }>({ frame: 0, nodes: [], pinned: new Set() });

  const stopGlide = (): void => {
    const { frame, nodes: glided, pinned } = glideRef.current;
    cancelAnimationFrame(frame);
    letGo(glided, pinned);
    glideRef.current = { frame: 0, nodes: [], pinned: new Set() };
  };

  /**
   * Moves every node the reader did not drop from `from` to where the forces bring it to rest, which
   * `settle` works out first. Each node is held on its way, or the engine, which a new shape restarts,
   * would pull it off. A new shape reaches the engine after the commit, so the forces are ticked only
   * once every node carries the velocity the engine gives the nodes it takes in. The view glides along
   * to the frame of the settled drawing, unless the reader made a view of their own.
   */
  const glide = (glided: ReadonlyArray<PlacedNode<N>>, from: ReadonlyMap<string, Point>): void => {
    stopGlide();
    const pinned = freeIds(glided);
    const holdAt = (node: PlacedNode<N>, point: Point | undefined): void => {
      node.x = point?.x ?? node.x;
      node.y = point?.y ?? node.y;
      node.fx = node.x;
      node.fy = node.y;
      node.vx = 0;
      node.vy = 0;
    };
    for (const node of glided) {
      if (pinned.has(node.id)) {
        holdAt(node, from.get(node.id));
      }
    }
    glideRef.current = { frame: 0, nodes: glided, pinned };
    const begin = (): void => {
      const graph = graphRef.current;
      if (graph === undefined || glided.some((node) => node.vx === undefined)) {
        glideRef.current.frame = requestAnimationFrame(begin);
        return;
      }
      letGo(glided, pinned);
      const forces = FORCE_NAMES.flatMap((name) => {
        const force = graph.d3Force(name);
        return force === undefined || force === null ? [] : [force];
      });
      settle(glided, forces, { alphaMin: FREE_ALPHA_MIN, alphaDecay: ALPHA_DECAY, velocityDecay: VELOCITY_DECAY, maxTicks: FREE_WARMUP_TICKS });
      const targets = new Map(glided.map((node) => [node.id, { x: node.x ?? 0, y: node.y ?? 0 }]));
      for (const node of glided) {
        if (pinned.has(node.id)) {
          holdAt(node, from.get(node.id));
        }
      }
      const view: Frame = { zoom: graph.zoom(), ...graph.centerAt() };
      const framed = viewByHandRef.current ? null : frameRef.current(targets);
      framingStoppedRef.current = false;
      const duration = prefersReducedMotion() ? 0 : GLIDE_MS;
      const startedAt = performance.now();
      const step = (): void => {
        const progress = duration === 0 ? 1 : Math.min(1, (performance.now() - startedAt) / duration);
        const eased = easeInOutCubic(progress);
        for (const node of glided) {
          const target = targets.get(node.id);
          if (pinned.has(node.id) && target !== undefined) {
            const start = from.get(node.id) ?? target;
            holdAt(node, { x: mix(start.x, target.x, eased), y: mix(start.y, target.y, eased) });
          }
        }
        if (framed !== null && !framingStoppedRef.current) {
          // The canvas may have been resized since the frame was worked out: the last step frames the drawing at rest.
          const landing = progress < 1 ? framed : frameRef.current() ?? framed;
          applyFrame(graph, { zoom: mix(view.zoom, landing.zoom, eased), x: mix(view.x, landing.x, eased), y: mix(view.y, landing.y, eased) }, 0);
        } else {
          repaint(graph);
        }
        if (progress < 1) {
          glideRef.current.frame = requestAnimationFrame(step);
        } else {
          stopGlide();
        }
      };
      step();
    };
    begin();
  };

  const drawnPositions = (placed: ReadonlyArray<PlacedNode<N>>): Map<string, Point> =>
    new Map(placed.map((node) => [node.id, { x: node.x ?? 0, y: node.y ?? 0 }]));

  useEffect(() => () => cancelAnimationFrame(glideRef.current.frame), []);

  /** A change of layout moves every node, which the view follows from the whole drawing. */
  const shownLayoutRef = useRef(layout);
  useEffect(() => {
    if (shownLayoutRef.current === layout) {
      return;
    }
    shownLayoutRef.current = layout;
    zoomedByHandRef.current = false;
    viewByHandRef.current = false;
    restoredViewRef.current = undefined;
  }, [layout]);

  /**
   * The layered layout, laid out again whenever the drawing changes: each node the reader did not
   * drop slides from where it is drawn to its place and is pinned there. Leaving the layout hands
   * those nodes back to the forces.
   */
  const layeredRef = useRef<LayeredLayout | null>(null);
  useEffect(() => {
    if (!isLayered) {
      layeredRef.current = null;
      return;
    }
    const free = unheldIds(graphData.nodes, heldIdsRef.current);
    const laid = layOutInLayers(graphData.nodes, graphData.links, halfHeightBy(measuresRef.current), measuresRef.current.columnGap);
    layeredRef.current = laid;
    const slides = graphData.nodes.flatMap((node) => {
      const to = laid.positions.get(node.id);
      return to === undefined || !free.has(node.id) ? [] : [{ node, from: { x: node.x ?? to.x, y: node.y ?? to.y }, to }];
    });
    const instant = prefersReducedMotion();
    const started = performance.now();
    let frame = 0;
    const step = (now: number): void => {
      const progress = instant ? 1 : Math.min(1, (now - started) / LAYERED_MOVE_MS);
      slideAlong(slides, progress);
      if (progress < 1) {
        frame = requestAnimationFrame(step);
      }
      const graph = graphRef.current;
      if (graph !== undefined) {
        repaint(graph);
      }
    };
    step(started);
    return () => cancelAnimationFrame(frame);
  }, [isLayered, graphData, relayoutSignal, incomingSignature]);

  const wasLayeredRef = useRef(isLayered);
  useEffect(() => {
    const wasLayered = wasLayeredRef.current;
    wasLayeredRef.current = isLayered;
    if (!wasLayered || isLayered) {
      return;
    }
    letGo(graphData.nodes, unheldIds(graphData.nodes, heldIdsRef.current));
    if (isFree) {
      glide(graphData.nodes, drawnPositions(graphData.nodes));
    } else {
      graphRef.current?.d3ReheatSimulation();
    }
  });

  useEffect(() => {
    const graph = graphRef.current;
    if (graph !== undefined) {
      repaint(graph);
    }
  });

  /** The first drawing is settled before it is shown; every later one glides from the drawing before it. */
  const glidedDataRef = useRef(graphData);
  useEffect(() => {
    if (glidedDataRef.current === graphData) {
      return;
    }
    glidedDataRef.current = graphData;
    if (isFree && isRevealed) {
      glide(graphData.nodes, drawnPositions(graphData.nodes));
    }
  });

  /** Arranging the graph in columns or not moves every node, which the view follows. */
  const arrangementRef = useRef(inColumns);
  useEffect(() => {
    if (arrangementRef.current === inColumns) {
      return;
    }
    arrangementRef.current = inColumns;
    zoomedByHandRef.current = false;
    viewByHandRef.current = false;
    restoredViewRef.current = undefined;
    glide(graphData.nodes, drawnPositions(graphData.nodes));
  });

  const framedKey = framedNodeIds === undefined ? '' : [framedNodeIds[0], ...[...framedNodeIds.slice(1)].sort()].join();
  useEffect(() => {
    const graph = graphRef.current;
    const container = containerRef.current;
    const framedIds = framedKey.split(',');
    const framed = graphData.nodes.filter((node) => framedIds.includes(node.id))
      .sort((first, second) => framedIds.indexOf(first.id) - framedIds.indexOf(second.id));
    if (graph === undefined || container === null || framed.length === 0 || framed.some((node) => node.x === undefined)) {
      return;
    }
    const measured = { width: container.clientWidth, height: container.clientHeight };
    const panels = clearRef.current.panels(container);
    const boxes = framed.map((node) => clearRef.current.boxOf(node));
    const current = { zoom: graph.zoom(), ...graph.centerAt() };
    const options = { padding: FOLLOW_MARGIN, minZoom: lowestZoom, maxZoom: Math.max(current.zoom, lowestZoom), boxScale: textScaleAt };
    if (boxesClearAt(boxes, current, measured, panels, options)) {
      return;
    }
    const fitting = frameBoxes(boxes, measured, panels, options);
    if (fitting === null) {
      return;
    }
    zoomedByHandRef.current = true;
    restoredViewRef.current = undefined;
    if (fitting.zoom >= current.zoom * FRAMING_ZOOM_OUT && boxesClearAt(boxes, fitting, measured, panels, options)) {
      applyFrame(graph, fitting, zoomMs);
      return;
    }
    const [first] = framed;
    const target = frameBoxes([clearRef.current.boxOf(first)], measured, panels, { ...options, minZoom: current.zoom, maxZoom: current.zoom });
    graph.zoom(current.zoom, zoomMs);
    graph.centerAt(target?.x ?? first.x ?? 0, target?.y ?? first.y ?? 0, zoomMs);
  }, [framedKey, graphData, rightInset, lowestZoom, zoomMs]);

  const frameWhole = (graph: GraphHandle<N, L>, ms: number): void => {
    zoomedByHandRef.current = false;
    viewByHandRef.current = false;
    restoredViewRef.current = undefined;
    const framed = frameRef.current();
    if (framed !== null) {
      applyFrame(graph, framed, ms);
    }
  };

  const fitWhole = (graph: GraphHandle<N, L>, ms: number): void => {
    closeCard();
    frameWhole(graph, ms);
  };

  /** A move cut short lands where it was going, so no node is left pinned half way. */
  const finishFocusMove = (): void => {
    const move = focusMoveRef.current;
    focusMoveRef.current = null;
    if (move !== null) {
      cancelAnimationFrame(move.frame);
      move.finish();
    }
  };
  useEffect(() => () => cancelAnimationFrame(focusMoveRef.current?.frame ?? 0), []);

  /**
   * Glides each of `moves` to its target while the view glides to the frame of the drawing with the
   * nodes at `at`, over `GLIDE_MS` or at once under reduced motion. Every node is pinned on the way,
   * and stays pinned where it lands: `done` says whether that is what the caller wants.
   */
  const glideNodes = (moves: ReadonlyArray<NodeMove>, at: ReadonlyMap<string, Point>, done: () => void): void => {
    finishFocusMove();
    stopGlide();
    zoomedByHandRef.current = false;
    viewByHandRef.current = false;
    restoredViewRef.current = undefined;
    const graph = graphRef.current;
    const view: Frame | null = graph === undefined ? null : { zoom: graph.zoom(), ...graph.centerAt() };
    const framed = frameRef.current(at);
    framingStoppedRef.current = false;
    const duration = prefersReducedMotion() ? 0 : GLIDE_MS;
    const startedAt = clockNow();
    const finish = (): void => {
      glideAlong(moves, 1);
      done();
    };
    const step = (): void => {
      const progress = duration === 0 ? 1 : Math.min(1, (clockNow() - startedAt) / duration);
      glideAlong(moves, progress);
      if (graph !== undefined) {
        if (view !== null && framed !== null && !framingStoppedRef.current) {
          const landing = progress < 1 ? framed : frameRef.current(at) ?? framed;
          const eased = easeInOutCubic(progress);
          applyFrame(graph, { zoom: mix(view.zoom, landing.zoom, eased), x: mix(view.x, landing.x, eased), y: mix(view.y, landing.y, eased) }, 0);
        } else {
          repaint(graph);
        }
      }
      if (progress < 1) {
        focusMoveRef.current = { frame: requestAnimationFrame(step), finish };
      } else {
        focusMoveRef.current = null;
        done();
      }
    };
    step();
  };

  /**
   * Arranges the whole drawing around `ids` by their distance in links, from where it stands, and
   * pins every node there: the saved arrangement is neither read nor written, and what was drawn
   * before is remembered for `leaveFocus`. Asking again moves the centres without forgetting it.
   */
  const startFocus = (askedIds: ReadonlyArray<string>, depth: FocusHops = hops, givenExtraIds: ReadonlySet<string> = NO_IDS): boolean => {
    // A focus has one centre: the node asked last, so centring another one replaces it.
    const ids = askedIds.slice(-1);
    const everyNode = graphData.nodes;
    const linkEnds = graphData.links.map((placed) => ({ id: placed.id, source: linkEndId(placed.source), target: linkEndId(placed.target) }));
    const depthReach = focusReach(everyNode.map((node) => node.id), linkEnds, ids, depth, focusHops?.passesThrough);
    const extraIds = new Set(everyNode.filter((node) => givenExtraIds.has(node.id) && !depthReach.within.has(node.id)).map((node) => node.id));
    const within = extraIds.size === 0 ? depthReach.within : new Set([...depthReach.within, ...extraIds]);
    const beyond = depthReach.beyond - extraIds.size;
    const drawn = everyNode.filter((node) => within.has(node.id));
    const boxes = new Map(drawn.filter((node) => ids.includes(node.id)).map((node): [string, SourceBox] => {
      const box = nodeBox?.(node);
      const reach = nodeReach(node);
      return [node.id, { halfWidth: box?.halfWidth ?? reach + CAPTION_REACH, above: box === undefined ? reach : box.halfHeight, below: box?.halfHeight ?? reach + CAPTION_REACH }];
    }));
    const spacing = focusSpacing(drawn.map(nodeReach));
    const layOutWith = (zoom: number | null): ReturnType<typeof layOutAroundCentres> => layOutAroundCentres(
      drawn.map((node) => node.id),
      linkEnds,
      ids,
      { ...spacing, boxes: zoom === null ? boxes : new Map([...boxes].map(([id, box]): [string, SourceBox] => [id, { ...box, halfWidth: Math.max(box.halfWidth, centreNameHalfWidth(zoom)) }])) },
      focusHops?.passesThrough,
    );
    let laid = layOutWith(null);
    if (laid.centreIds.length === 0) {
      return false;
    }
    // Names keep their size on screen, so how much of the drawing they take depends on the zoom the drawing ends up fitted at.
    for (let pass = 0; pass < CENTRE_NAME_PASSES && laid.centreIds.length > 1; pass += 1) {
      const zoom = frameRef.current(new Map([...laid.placements].map(([id, placement]): [string, Point] => [id, { x: placement.x, y: placement.y }])))?.zoom;
      if (zoom === undefined) {
        break;
      }
      laid = layOutWith(zoom);
    }
    const kept = focusMemoryRef.current?.data === graphData ? focusMemoryRef.current : null;
    focusMemoryRef.current = kept ?? { data: graphData, layoutName: layout, inColumns, memory: rememberNodes(everyNode) };
    const at = new Map([...laid.placements].map(([id, placement]): [string, Point] => [id, { x: placement.x, y: placement.y }]));
    const points = [...at.values()];
    // The nodes no link reaches ring the drawing, and a label among them would be outside it.
    const reachedBounds = boundsOf([...laid.placements].filter(([, placement]) => placement.ring < laid.radii.length).map(([, placement]) => placement));
    const moves = drawn.flatMap((node): Array<NodeMove> => {
      const to = at.get(node.id);
      return to === undefined ? [] : [{ node, from: { x: node.x ?? to.x, y: node.y ?? to.y }, to }];
    });
    closeCard();
    setFocus({
      centreIds: laid.centreIds,
      hops: depth,
      extraIds,
      beyond,
      shown: { ...graphData, nodes: drawn, links: graphData.links.filter((placed) => within.has(linkEndId(placed.source)) && within.has(linkEndId(placed.target))) },
      layout: laid,
      fadedIds: focusFadedIds(laid.unreachableIds, linkEnds),
      labelAngles: laid.radii.map((radius) => freestAngle(radius, points, FOCUS_LABEL_CANDIDATES, FOCUS_LABEL_CLEARANCE, reachedBounds)),
      data: graphData,
      layoutName: layout,
      inColumns,
    });
    glideNodes(moves, at, () => undefined);
    return true;
  };

  /** Gives every node back its place and its pin from before the focus, gliding there. */
  const leftByReaderRef = useRef(false);
  const dragStartRef = useRef<Placement | null>(null);
  const leaveFocus = (): void => {
    leftByReaderRef.current = focus !== null;
    const remembered = focusMemoryRef.current;
    focusMemoryRef.current = null;
    leftFocusOnRef.current = focusOnKey;
    setStaleFocus(null);
    setFocus(null);
    if (remembered === null || remembered.data !== graphData) {
      return;
    }
    const at = new Map<string, Point>();
    const moves = graphData.nodes.flatMap((node): Array<NodeMove> => {
      const was = remembered.memory.get(node.id);
      if (was?.x === undefined || was.y === undefined) {
        return [];
      }
      const to = { x: was.x, y: was.y };
      at.set(node.id, to);
      return [{ node, from: { x: node.x ?? to.x, y: node.y ?? to.y }, to }];
    });
    glideNodes(moves, at, () => {
      recallNodes(graphData.nodes, remembered.memory);
      followSelectionRef.current();
    });
  };

  /** The nodes a focus is asked for: the selection in the order it was picked, else the node the caller shows. */
  const focusCandidates = (): Array<string> => {
    const picks = [...drawnPicked.nodeIds];
    return picks.length > 0 || callerSelection?.kind !== 'node' ? picks : [callerSelection.id];
  };

  /** The caller's selection when the reader clicked: its answer, a render later, is the step recorded. */
  const awaitedAnswerRef = useRef<{ before: SelectedElement | null } | null>(null);
  const awaitAnswer = (): void => {
    const awaited = { before: callerSelection };
    awaitedAnswerRef.current = awaited;
    // A selection that changes later on is not the click's answer.
    setTimeout(() => {
      if (awaitedAnswerRef.current === awaited) {
        awaitedAnswerRef.current = null;
      }
    }, SELECTION_ANSWER_MS);
  };
  const selectToward = (target: SelectedElement | null): void => {
    if (target === null) {
      onNodeClick(undefined);
    } else if (target.kind === 'node') {
      const node = drawnData.nodes.find((candidate) => candidate.id === target.id);
      if (node !== undefined) {
        onNodeClick(node);
      }
    } else {
      const link = givenLinks.find((candidate) => candidate.id === target.id);
      if (link !== undefined) {
        onLinkClick?.(link);
      }
    }
  };
  const selectTowardRef = useRef(selectToward);
  useEffect(() => {
    selectTowardRef.current = selectToward;
  });
  const callerSelectionKey = callerSelection === null ? '' : `${callerSelection.kind}:${callerSelection.id}`;
  useEffect(() => {
    const awaited = awaitedAnswerRef.current;
    const answer = callerSelectionKey === '' ? null : decodeElement(callerSelectionKey);
    if (awaited === null || sameElement(awaited.before, answer)) {
      return;
    }
    awaitedAnswerRef.current = null;
    const { before } = awaited;
    const name = answer?.kind === 'node' ? namesOfRef.current(new Set([answer.id])) : '';
    history.record({
      label: answer === null ? t`clear the selection` : (answer.kind === 'node' ? t`select ${name}` : t`select a link`),
      undo: () => selectTowardRef.current(before),
      redo: () => selectTowardRef.current(answer),
    });
  }, [callerSelectionKey, history]);

  const keptNowRef = useRef<KeptGraphState>({ centreIds: [], pickedNodeIds: [] });
  /** What a selection action ran on: it empties the selection, yet a graph left for the action's sake is owed that selection on its return. */
  const actedOnRef = useRef<ReadonlyArray<string> | null>(null);
  const addressedCentres = focusHops?.centres;
  const startFocusRef = useRef(startFocus);
  const leaveFocusRef = useRef(leaveFocus);
  const focusTo = (target: FocusShape | null): void => {
    if (target === null) {
      leaveFocusRef.current();
    } else {
      startFocusRef.current(target.centreIds, target.hops, target.extraIds);
    }
  };
  const focusShape = (): FocusShape | null => (focused === null ? null : { centreIds: focused.centreIds, hops: focused.hops, extraIds: focused.extraIds });
  // A surface holding the centres in the address records the focus there.
  const recordsFocus = addressedCentres === undefined;
  const startFocusByReader = (ids: ReadonlyArray<string>, depth: FocusHops = hops, extraIds: ReadonlySet<string> = NO_IDS): boolean => {
    const before = focusShape();
    const started = startFocus(ids, depth, extraIds);
    if (started && recordsFocus) {
      const names = namesOf(new Set(ids));
      const label = extraIds.size > 0 ? t`expand the neighbours` : t`centre on ${names}`;
      history.record({ label, undo: () => focusTo(before), redo: () => focusTo({ centreIds: ids, hops: depth, extraIds }) });
    }
    return started;
  };
  const leaveFocusByReader = (): void => {
    const before = focusShape();
    leaveFocus();
    if (before !== null && recordsFocus) {
      history.record({ label: t`leave the centred view`, undo: () => focusTo(before), redo: () => focusTo(null) });
    }
  };
  const centresToRestoreRef = useRef<ReadonlyArray<string>>(addressedCentres === undefined ? (keptOnReturn?.centreIds ?? []) : []);
  useEffect(() => {
    startFocusRef.current = startFocus;
    leaveFocusRef.current = leaveFocus;
    if (drawnPicked.nodeIds.size > 0) {
      actedOnRef.current = null;
    }
    keptNowRef.current = { centreIds: focused?.centreIds ?? [], pickedNodeIds: actedOnRef.current ?? [...drawnPicked.nodeIds] };
  });
  useEffect(() => {
    if (keepsStateAs === undefined) {
      return undefined;
    }
    forgetGraphState(keepsStateAs);
    return () => keepGraphState(keepsStateAs, keptNowRef.current);
  }, [keepsStateAs]);
  const addressedKey = addressedCentres?.join('\n') ?? null;
  const followedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const followKey = `${addressedKey}|${layout}|${String(inColumns)}`;
    if (addressedCentres === undefined || !isRevealed || followedKeyRef.current === followKey) {
      return;
    }
    const current = (focused ?? staleFocus)?.centreIds ?? [];
    if (addressedCentres.length === 0) {
      leftFocusOnRef.current = focusOnKey;
    }
    if (sameCentreIds(current, addressedCentres)) {
      followedKeyRef.current = followKey;
      return;
    }
    if (addressedCentres.length === 0) {
      followedKeyRef.current = followKey;
      leaveFocusRef.current();
      return;
    }
    if (addressedCentres.every((id) => graphData.nodes.some((node) => node.id === id))) {
      followedKeyRef.current = followKey;
      startFocusRef.current(addressedCentres);
    }
  }, [addressedCentres, addressedKey, focusOnKey, isRevealed, graphData, focused, staleFocus, layout, inColumns]);
  useEffect(() => {
    const centres = centresToRestoreRef.current;
    if (centres.length === 0 || !isRevealed) {
      return;
    }
    const drawnCentres = centres.filter((id) => graphData.nodes.some((node) => node.id === id));
    centresToRestoreRef.current = [];
    if (drawnCentres.length > 0) {
      startFocusRef.current(drawnCentres);
    }
  }, [isRevealed, graphData]);

  useEffect(() => {
    if (staleFocus === null || focused !== null || !isRevealed) {
      return;
    }
    const drawnCentres = staleFocus.centreIds.filter((id) => graphData.nodes.some((node) => node.id === id));
    if (drawnCentres.length > 0) {
      startFocusRef.current(drawnCentres, staleFocus.hops, staleFocus.extraIds);
    }
  }, [staleFocus, focused, isRevealed, graphData]);

  const changeHops = (next: FocusHops): void => {
    const before = hops;
    setOwnHops(next);
    focusHops?.onChange?.(next);
    if (before !== next) {
      const depthTo = (value: FocusHops): void => {
        setOwnHops(value);
        focusHopsRef.current?.onChange?.(value);
      };
      history.record({ label: depthStepLabel(next), undo: () => depthTo(before), redo: () => depthTo(next) });
    }
  };
  const onFocusChangeRef = useRef(focusHops?.onFocusChange);
  const focusHopsRef = useRef(focusHops);
  useEffect(() => {
    onFocusChangeRef.current = focusHops?.onFocusChange;
    focusHopsRef.current = focusHops;
  });
  const reportedFocus = focused ?? staleFocus;
  const focusedHops = reportedFocus?.hops ?? null;
  const focusedCentres = reportedFocus === null ? '' : reportedFocus.centreIds.join('\n');
  useEffect(() => {
    const dropped = focusedHops === null && !leftByReaderRef.current;
    leftByReaderRef.current = false;
    onFocusChangeRef.current?.(focusedHops === null ? null : { centreIds: focusedCentres.split('\n'), hops: focusedHops }, dropped);
  }, [focusedHops, focusedCentres]);
  /** A depth a surface owns reaches the graph after its own round trip, so the focus follows the depth and not the pick. */
  useEffect(() => {
    if (focused !== null && focused.hops !== hops) {
      startFocusRef.current(focused.centreIds, hops);
    }
  }, [hops, focused]);
  useEffect(() => {
    if (focusOnKey === '' || !isRevealed || focusMemoryRef.current !== null || leftFocusOnRef.current === focusOnKey || (addressedCentres === undefined && (keptOnReturn?.centreIds.length ?? 0) > 0)) {
      return;
    }
    if (focusOn?.some((id) => graphData.nodes.some((node) => node.id === id)) === true) {
      startFocusRef.current(focusOn);
    }
  }, [isRevealed, graphData, focusOnKey, focusOn, keptOnReturn, addressedCentres]);

  const toggleFocus = (): boolean => {
    if (focusMemoryRef.current !== null) {
      leaveFocusByReader();
      return true;
    }
    return startFocusByReader(focusCandidates());
  };

  /**
   * Once the drawing stands still, the view frames the whole of it, as Recentre does, unless the
   * reader has moved the view already. The first frame comes before a late arrangement or a resize
   * has settled the nodes, and a saved arrangement can pin a node where this window cannot show it.
   * The saved places are left as they are.
   */
  const arrangementKey = arrangement?.key;
  // The node set and a fit request are part of the drawing: a layer toggled on keeps the same keys but hands the view a new drawing to check.
  // A canvas resized is one too, unless it holds its frame: the panels reflow after the resize's own frame, which fits a stale room.
  const drawingKey = `${arrangementKey ?? viewKey ?? ''}:${nodesDigest}:${fitSignal}:${holdsFrame === true ? '' : `${size.width}x${size.height}`}`;
  const checkedDrawingRef = useRef<string | undefined>(undefined);
  const frameUnseenRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    frameUnseenRef.current = () => {
      const graph = graphRef.current;
      if (graph === undefined) {
        return;
      }
      checkedDrawingRef.current = drawingKey;
      if (zoomedByHandRef.current || framingStoppedRef.current) {
        return;
      }
      frameWhole(graph, zoomMs);
    };
  });
  useEffect(() => {
    if (!isRevealed || awaitingArrangement || checkedDrawingRef.current === drawingKey) {
      return undefined;
    }
    let frame = 0;
    let quietFrames = 0;
    let framesLeft = SETTLE_FRAMES;
    let before = graphData.nodes.map((node) => ({ x: node.x ?? 0, y: node.y ?? 0 }));
    const watch = (): void => {
      const after = graphData.nodes.map((node) => ({ x: node.x ?? 0, y: node.y ?? 0 }));
      quietFrames = largestMove(before, after) < SETTLED_MOVE ? quietFrames + 1 : 0;
      before = after;
      framesLeft -= 1;
      if (quietFrames >= SETTLED_QUIET_FRAMES || framesLeft === 0) {
        frameUnseenRef.current();
        return;
      }
      // The nodes may still be moving when the first frame is fitted, which a slow frame rate leaves on their earlier places.
      const graph = graphRef.current;
      const tracked = zoomedByHandRef.current || framingStoppedRef.current || focusMoveRef.current !== null || glideRef.current.frame !== 0 ? null : frameRef.current();
      if (graph !== undefined && tracked !== null) {
        applyFrame(graph, tracked, 0);
      }
      frame = requestAnimationFrame(watch);
    };
    frame = requestAnimationFrame(watch);
    return () => cancelAnimationFrame(frame);
  }, [isRevealed, awaitingArrangement, drawingKey, graphData, size]);

  /** An inset gone hands back the canvas its framing packed the drawing short of, unless the reader made a view of their own since. */
  const insetRef = useRef(rightInset ?? 0);
  useEffect(() => {
    const previous = insetRef.current;
    insetRef.current = rightInset ?? 0;
    const graph = graphRef.current;
    if (graph === undefined || previous === 0 || insetRef.current > 0 || viewByHandRef.current) {
      return;
    }
    fitWhole(graph, zoomMs);
  });

  /** The legend appearing or going leaves the drawing under it or short of room, which a fit corrects unless the reader made a view of their own. */
  const legendShownRef = useRef(legendVisible);
  useEffect(() => {
    const previous = legendShownRef.current;
    legendShownRef.current = legendVisible;
    const graph = graphRef.current;
    if (graph === undefined || previous === legendVisible || viewByHandRef.current) {
      return;
    }
    fitWhole(graph, zoomMs);
  });

  /**
   * A programmatic fit ends a zoom too, so only a view the reader made is kept: the follow of a selection
   * raises `zoomedByHandRef` alone, and its view would reopen the graph on a corner of the drawing.
   * force-graph reports the graph point at the centre of the canvas as `x` and `y`, in place of the translation.
   */
  const keepView = (view: { k: number, x: number, y: number }): void => {
    if (viewKey === undefined) {
      return;
    }
    writeKeptView(viewKey, viewByHandRef.current
      ? { zoom: view.k, centre: { x: view.x, y: view.y }, nodes: nodeSetDigest(graphData.nodes.map((node) => node.id)) }
      : undefined);
  };

  /**
   * The view follows the node of a selection whose name does not stand whole in the room the panels
   * leave: one chosen from outside the canvas, panned out of view, or a click at the edge.
   */
  const followSelection = (): void => {
    const graph = graphRef.current;
    const container = containerRef.current;
    const node = drawnData.nodes.find((candidate) => candidate.id === followedNodeId);
    if (graph === undefined || container === null || node === undefined || !isRevealed) {
      return;
    }
    const measured = { width: container.clientWidth, height: container.clientHeight };
    const panels = clearRef.current.panels(container);
    const box = clearRef.current.boxOf(node, undefined, 'follow');
    const current = { zoom: graph.zoom(), ...graph.centerAt() };
    const options = { padding: FOLLOW_MARGIN, minZoom: current.zoom, maxZoom: current.zoom, boxScale: textScaleAt };
    if (!boxesClearAt([box], current, measured, panels, options)) {
      const target = frameBoxes([box], measured, panels, options);
      zoomedByHandRef.current = true;
      restoredViewRef.current = undefined;
      graph.centerAt(target?.x ?? node.x ?? 0, target?.y ?? node.y ?? 0, zoomMs);
    }
  };
  useEffect(() => {
    followSelectionRef.current = followSelection;
  });
  useEffect(() => {
    followSelectionRef.current();
  }, [followedNodeId, drawnData, zoomMs, isRevealed]);

  const currentLinks = new Map(links.map((link) => [link.id, link]));
  const linkOf = (placed: PlacedLink<N, L>): L => currentLinks.get(placed.id) ?? placed.link;

  /** Filled by the last frame painted, which is the only place a target's size in graph units is known. */
  const targetsRef = useRef<Array<ColumnGraphLinkTarget>>([]);
  const captionsRef = useRef<Array<CaptionBox>>([]);
  const loopTagsRef = useRef<Array<LoopTag>>([]);

  const isStraight = isFree || focused !== null;

  const curveOf = (placed: PlacedLink<N, L>, direction?: LinkDirection): Curve | null => {
    const { source, target } = placed;
    if (typeof source === 'string' || typeof target === 'string') {
      return null;
    }
    const from = { x: source.x ?? 0, y: source.y ?? 0, reach: nodeReach(source) + LINK_GAP };
    const to = { x: target.x ?? 0, y: target.y ?? 0, reach: nodeReach(target) + LINK_GAP };
    if (direction !== undefined) {
      return direction === 'forward' ? bowedCurve(from, to) : bowedCurve(to, from);
    }
    const route = routeOf(placed);
    if (route !== null) {
      return route.segments[Math.floor(route.segments.length / 2)];
    }
    return isStraight ? straightCurve(from, to) : edgeCurve(from, to, COLUMN_TOLERANCE);
  };

  const curvesOf = (placed: PlacedLink<N, L>): Array<{ curve: Curve, direction?: LinkDirection }> => {
    const directions: Array<LinkDirection | undefined> = isStraight && mirroredLink?.(linkOf(placed)) === true ? ['forward', 'backward'] : [undefined];
    return directions.flatMap((direction) => {
      const curve = curveOf(placed, direction);
      return curve === null ? [] : [{ curve, direction }];
    });
  };

  /** Several segments for a link the layered layout sends back along a lane or through the columns it skips. */
  const routeOf = (placed: PlacedLink<N, L>): LinkRoute | null => {
    const laid = layeredRef.current;
    const { source, target } = placed;
    if (!isLayered || focused !== null || laid === null || typeof source === 'string' || typeof target === 'string') {
      return null;
    }
    const from = { x: source.x ?? 0, y: source.y ?? 0, reach: nodeReach(source) + LINK_GAP };
    const to = { x: target.x ?? 0, y: target.y ?? 0, reach: nodeReach(target) + LINK_GAP };
    const lane = showsLoops ? laid.backLanes.get(placed.id) : undefined;
    if (lane !== undefined) {
      return { segments: laneRoute(from, to, lane, LEVEL_DISTANCE), closesLoop: true };
    }
    const waypoints = laid.waypoints.get(placed.id);
    const segments = waypoints === undefined ? null : passRoute(from, to, waypoints);
    return segments === null ? null : { segments, closesLoop: false };
  };

  useEffect(() => {
    loopBoxesRef.current = () => drawnData.links.flatMap((placed): Array<FitBox> => {
      const route = routeOf(placed);
      const lane = route?.closesLoop === true ? route.segments[1] : undefined;
      return lane === undefined ? [] : [lane.start, lane.c1, lane.c2, lane.end].map((point) => ({ ...point, halfWidth: LOOP_TAG_FIT_HALF_WIDTH, halfHeight: LOOP_TAG_FIT_HALF_HEIGHT }));
    });
  });

  /**
   * Drawn here rather than by the library's own link renderer, which runs a line from centre to
   * centre: a node is painted over it, so the line shows through whatever the node's own opacity
   * leaves translucent. Trimming both ends against `nodeReach` is what keeps one off the other.
   */
  const cursorNodeId = cursor?.kind === 'node' ? cursor.id : null;
  const hoveredNodeId = card?.id ?? cursorNodeId;
  const isFaded = (id: string): boolean => fadedIds?.has(id) === true;
  const fadesRest = fadingSelection !== null && fadingSelection === picked;
  /** What a filter fades is out of the pointer's reach, so out of any path the reader can follow. */
  const followableLinks = drawnData.links
    .map((placed) => ({ id: placed.id, source: linkEndId(placed.source), target: linkEndId(placed.target) }))
    .filter(({ id, source, target }) => !isFaded(id) && !isFaded(source) && !isFaded(target));
  const pathOf = (ends: readonly [string, string]): ReturnType<typeof shortestPath> => shortestPath(followableLinks, ends[0], ends[1]);
  const highlightedPath = pathEnds === null || !pathEnds.every((id) => drawnPicked.nodeIds.has(id)) ? null : pathOf(pathEnds);
  if (pathEnds !== null && highlightedPath === null) {
    setPathEnds(null);
  }
  // A hovered node previews its own neighbourhood, which the painters light; the path or the selection's comes back once the pointer leaves.
  const lit = fadesRest || hoveredNodeId !== null
    ? null
    : highlightedPath ?? selectionHighlight(drawnPicked, drawnData.links.map((placed) => ({ id: placed.id, source: linkEndId(placed.source), target: linkEndId(placed.target) })));
  const isLeftOut = (id: string): boolean => (fadesRest && !picked.nodeIds.has(id)) || (lit !== null && !lit.nodeIds.has(id)) || focused?.fadedIds.has(id) === true;
  const isLinkLeftOut = (placed: PlacedLink<N, L>): boolean => {
    const sourceId = typeof placed.source === 'string' ? placed.source : placed.source.id;
    const targetId = typeof placed.target === 'string' ? placed.target : placed.target.id;
    return (fadesRest && !(picked.nodeIds.has(sourceId) && picked.nodeIds.has(targetId)))
      || (lit !== null && !lit.linkIds.has(placed.id))
      || focused?.fadedIds.has(placed.id) === true;
  };
  const paintFadedIf = (faded: boolean, ctx: CanvasRenderingContext2D, paint: () => void): void => {
    if (!faded) {
      paint();
      return;
    }
    ctx.save();
    ctx.globalAlpha *= fadedAlpha();
    paint();
    ctx.restore();
  };
  const paintPlacedLink = (placed: PlacedLink<N, L>, ctx: CanvasRenderingContext2D, globalScale: number): void => {
    const route = routeOf(placed);
    const pointed = placed.id === pointedLinkId;
    for (const { curve, direction } of curvesOf(placed)) {
      paintFadedIf(isFaded(placed.id) || isLinkLeftOut(placed), ctx, () => {
        if (route !== null) {
          paintLink(linkOf(placed), curve, ctx, globalScale, hoveredNodeId, route, undefined, pointed);
        } else if (direction === undefined) {
          paintLink(linkOf(placed), curve, ctx, globalScale, hoveredNodeId, undefined, undefined, pointed);
        } else {
          paintLink(linkOf(placed), curve, ctx, globalScale, hoveredNodeId, undefined, direction, pointed);
        }
      });
    }
  };

  const paintLoopTags = (ctx: CanvasRenderingContext2D, globalScale: number): Array<LoopTag> => {
    const screenPx = 1 / globalScale;
    const surface = readCanvasColor('--fds-bg-elevation-default-layer-1', '#ffffff');
    const ink = readCanvasColor('--fds-text-default-secondary', '#52514e');
    const label = t`Loop`;
    ctx.save();
    // eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS font shorthand, not copy
    ctx.font = `600 ${LOOP_TAG_TEXT_PX * screenPx}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const half = {
      halfWidth: (ctx.measureText(label).width + LOOP_TAG_PADDING_PX * 2 * screenPx) / 2,
      halfHeight: (LOOP_TAG_HEIGHT_PX * screenPx) / 2,
    };
    const lanes = drawnData.links.flatMap((placed) => {
      const route = routeOf(placed);
      return route !== null && route.closesLoop ? [{ linkId: placed.id, lane: route.segments[1] }] : [];
    });
    const tags = placeLoopTags(lanes, half, LOOP_TAG_GAP_PX * screenPx);
    for (const { linkId, box } of tags) {
      paintFadedIf(isFaded(linkId), ctx, () => {
        ctx.beginPath();
        ctx.roundRect(box.x - box.halfWidth, box.y - box.halfHeight, box.halfWidth * 2, box.halfHeight * 2, box.halfHeight);
        ctx.fillStyle = surface;
        ctx.fill();
        ctx.lineWidth = screenPx;
        ctx.strokeStyle = ink;
        ctx.stroke();
        ctx.fillStyle = ink;
        ctx.fillText(label, box.x, box.y);
      });
    }
    ctx.restore();
    return tags;
  };

  const paintPlacedNode = (node: PlacedNode<N>, ctx: CanvasRenderingContext2D, globalScale: number): void =>
    paintFadedIf(isFaded(node.id) || isLeftOut(node.id), ctx, () => {
      if (node.id === markedNodeId) {
        paintHalo(ctx, node.x ?? 0, node.y ?? 0, nodeReach(node), nodeHalo?.(node)?.corner ?? null, { color: readCanvasColor('--fds-text-default-primary', '#0b0b0b'), alpha: MARKED_HALO_ALPHA });
      }
      const halo = node.id === pointedNodeId ? nodeHalo?.(node) : null;
      if (halo !== null && halo !== undefined) {
        paintHalo(ctx, node.x ?? 0, node.y ?? 0, nodeReach(node), halo.corner, { color: halo.color, alpha: HOVER_HALO_ALPHA }, HOVER_HALO_WIDTH);
      }
      paintNode(node, ctx, globalScale, hoveredNodeId, labelDetail(globalScale, drawnData.nodes.length));
    });

  const screenToGraph = (x: number, y: number): Point => graphRef.current?.screen2GraphCoords(x, y) ?? { x, y };

  const paintHeldMarks = (ctx: CanvasRenderingContext2D, globalScale: number): void => {
    if (heldIdsRef.current.size === 0 || focused !== null) {
      return;
    }
    const surface = readCanvasColor('--fds-bg-elevation-default-layer-1', '#ffffff');
    const ink = readCanvasColor('--fds-text-default-secondary', '#52514e');
    const radius = PIN_MARK_RADIUS / Math.min(1, globalScale);
    ctx.save();
    for (const node of drawnData.nodes) {
      if (!heldIdsRef.current.has(node.id)) {
        continue;
      }
      const offset = nodeReach(node) * Math.SQRT1_2;
      const x = (node.x ?? 0) - offset;
      const y = (node.y ?? 0) - offset;
      ctx.beginPath();
      ctx.arc(x, y, radius + 1.5 / globalScale, 0, Math.PI * 2);
      ctx.fillStyle = surface;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = ink;
      ctx.fill();
    }
    ctx.restore();
  };

  /** Dashed, in the accent, outside the halo of a selection, so it reads apart from one. */
  const paintCursor = (ctx: CanvasRenderingContext2D, globalScale: number): void => {
    if (cursor === null) {
      return;
    }
    ctx.save();
    ctx.strokeStyle = readCanvasColor('--fds-color-filigran-brand-primary', '#0079a8');
    ctx.lineWidth = 2 / globalScale;
    ctx.setLineDash([4 / globalScale, 3 / globalScale]);
    const node = cursor.kind === 'node' ? drawnData.nodes.find((candidate) => candidate.id === cursor.id) : undefined;
    const placed = cursor.kind === 'link' ? drawnData.links.find((candidate) => candidate.id === cursor.id) : undefined;
    if (node !== undefined) {
      ctx.beginPath();
      ctx.arc(node.x ?? 0, node.y ?? 0, nodeReach(node) + HALO_GAP + HALO_WIDTH + CURSOR_GAP / globalScale, 0, Math.PI * 2);
      ctx.stroke();
    } else if (placed !== undefined) {
      ctx.lineWidth = 3 / globalScale;
      for (const { curve } of curvesOf(placed)) {
        ctx.beginPath();
        ctx.moveTo(curve.start.x, curve.start.y);
        ctx.bezierCurveTo(curve.c1.x, curve.c1.y, curve.c2.x, curve.c2.y, curve.end.x, curve.end.y);
        ctx.stroke();
      }
    }
    ctx.restore();
  };

  /**
   * `exporting` draws every label, none of them selected or pointed at.
   */
  const paintLinkLabelLayer = (
    ctx: CanvasRenderingContext2D,
    globalScale: number,
    drawnNodes: ReadonlyArray<PlacedNode<N>>,
    drawnLinks: ReadonlyArray<PlacedLink<N, L>>,
    names: ReadonlyArray<Box>,
    exporting: boolean,
  ): void => {
    if (linkLabel === undefined) {
      return;
    }
    const readable = exporting || linkLabelsReadable(globalScale, drawnNodes.length);
    const requests: Array<LinkLabelRequest> = [];
    for (const placed of drawnLinks) {
      if (!exporting && (isFaded(placed.id) || isLinkLeftOut(placed))) {
        continue;
      }
      const link = linkOf(placed);
      const sourceId = typeof placed.source === 'string' ? placed.source : placed.source.id;
      const targetId = typeof placed.target === 'string' ? placed.target : placed.target.id;
      const selected = !exporting && (isElement(callerSelection, 'link', placed.id) || drawnPicked.linkIds.has(placed.id));
      const pointed = !exporting && placed.id === pointedLinkId;
      const touchesHovered = !exporting && hoveredNodeId !== null && (sourceId === hoveredNodeId || targetId === hoveredNodeId);
      const route = routeOf(placed);
      for (const { curve, direction } of curvesOf(placed)) {
        const label = linkLabel(link, direction, exporting ? null : hoveredNodeId, pointed);
        if (label === null || (!readable && !selected && !pointed)) {
          continue;
        }
        let priority = 0;
        if (selected) {
          priority = 3;
        } else if (label.onPath === true) {
          priority = 2;
        } else if (pointed || touchesHovered) {
          priority = 1;
        }
        const segments = strokedSegments(route?.segments ?? [curve], ARROW_LENGTH, label.heads === 'both' ? ARROW_LENGTH : 0);
        requests.push({ linkId: placed.id, text: label.text, priority, spots: labelSpots(segments) });
      }
    }
    const nameless = paintOverlay === undefined;
    const obstacles = [
      ...drawnNodes.map((node): Box => ({ x: node.x ?? 0, y: node.y ?? 0, halfWidth: nodeReach(node), halfHeight: nodeReach(node) })),
      ...(nameless
        ? drawnNodes.map((node): Box => {
          const depth = captionDepth?.(node) ?? CAPTION_REACH;
          return { x: node.x ?? 0, y: (node.y ?? 0) + nodeReach(node) + depth / 2, halfWidth: MAX_LABEL_WIDTH / 2, halfHeight: depth / 2 };
        })
        : names),
    ];
    paintLinkLabels(ctx, requests, linkLabelSize(globalScale), obstacles, {
      background: readCanvasColor('--fds-bg-elevation-default-layer-1', '#ffffff'),
      emphasised: readCanvasColor('--fds-text-default-primary', '#0b0b0b'),
      plain: readCanvasColor('--fds-text-default-secondary', '#52514e'),
    });
  };

  const canvasBounds = (): { left: number, top: number, right: number, bottom: number } | null => {
    const container = containerRef.current;
    if (container === null || graphRef.current === undefined) {
      return null;
    }
    const topLeft = screenToGraph(0, 0);
    const bottomRight = screenToGraph(container.clientWidth, container.clientHeight);
    return { left: topLeft.x, top: topLeft.y, right: bottomRight.x, bottom: bottomRight.y };
  };

  const coveredBounds = (): Array<Extent> => {
    const container = containerRef.current;
    if (container === null || graphRef.current === undefined) {
      return [];
    }
    return panelsOver(container).map((panel) => {
      const topLeft = screenToGraph(panel.left, panel.top);
      const bottomRight = screenToGraph(panel.right, panel.bottom);
      return { left: topLeft.x, top: topLeft.y, right: bottomRight.x, bottom: bottomRight.y };
    });
  };

  const paintAbove = (ctx: CanvasRenderingContext2D, globalScale: number): void => {
    paintHeldMarks(ctx, globalScale);
    paintFocusCentres(ctx, globalScale);
    loopTagsRef.current = isLayered ? paintLoopTags(ctx, globalScale) : [];
    const names: Array<Box> = [];
    if (paintOverlay !== undefined) {
      const captions: Array<CaptionBox> = [];
      captionsRef.current = captions;
      targetsRef.current = paintOverlay(ctx, globalScale, {
        nodes: drawnData.nodes,
        links: drawnData.links.map((placed) => ({ link: linkOf(placed), curve: curveOf(placed), route: routeOf(placed) ?? undefined })),
        screenToGraph,
        bounds: canvasBounds(),
        covered: coveredBounds,
        centreIds: new Set(focused?.centreIds ?? []),
        hoveredNodeId,
        isFaded: (id) => isFaded(id) || focused?.fadedIds.has(id) === true,
        isOutsideSelection: (id) => lit !== null && !lit.nodeIds.has(id) && !lit.linkIds.has(id),
        labels: labelDetail(globalScale, drawnData.nodes.length),
        reportCaption: (nodeId, box) => {
          captions.push({ nodeId, box });
          names.push(box);
        },
        reportName: (box) => {
          names.push(box);
        },
      });
    }
    paintLinkLabelLayer(ctx, globalScale, drawnData.nodes, drawnData.links, names, false);
    paintCursor(ctx, globalScale);
  };

  const toastExportFailed = (): void => {
    toast({ title: t`Error`, description: t`The image could not be exported.`, variant: 'destructive', duration: 2000 });
  };

  /**
   * Every name drawn whatever the crowding, with nothing hovered: the pointer is where the reader
   * happened to leave it, not what they prepared. What a filter fades is left out, as hidden nodes are.
   */
  const exportImage = (): void => {
    if (imageCaption === undefined) {
      return;
    }
    const placed = drawnData.nodes.filter((node) => node.x !== undefined && node.y !== undefined && !isFaded(node.id));
    const drawnLinks = drawnData.links.filter((link) => !isFaded(link.id));
    const boxes = placed.flatMap((node): Array<Box> => {
      const reach = nodeReach(node);
      const box = nodeBox?.(node) ?? { halfWidth: reach + EXPORT_SIDE_NAME_WIDTH, halfHeight: reach + CAPTION_REACH };
      const ring = node.ringRadius === undefined ? [] : [{ x: 0, y: 0, halfWidth: node.ringRadius, halfHeight: node.ringRadius }];
      return [{ x: node.x ?? 0, y: node.y ?? 0, ...box }, ...ring];
    });
    const routeBoxes = drawnLinks.flatMap((link) => routeOf(link)?.segments ?? []).flatMap((segment): Array<Box> => [segment.start, segment.c1, segment.c2, segment.end]
      .map((point) => ({ ...point, halfWidth: 0, halfHeight: 0 })));
    const fullDetail: LabelDetail = { names: true, types: true };
    const caption = imageCaption();
    const now = new Date();
    const canvas = renderGraphImage({
      boxes: [...boxes, ...routeBoxes],
      paint: (ctx, globalScale, toGraph) => {
        paintUnderlay?.(ctx, globalScale);
        for (const link of drawnLinks) {
          const route = routeOf(link);
          for (const { curve, direction } of curvesOf(link)) {
            if (route === null) {
              paintLink(linkOf(link), curve, ctx, globalScale, null, undefined, direction);
            } else {
              paintLink(linkOf(link), curve, ctx, globalScale, null, route);
            }
          }
        }
        for (const node of placed) {
          paintNode(node, ctx, globalScale, null, fullDetail);
        }
        const names: Array<Box> = [];
        paintOverlay?.(ctx, globalScale, {
          nodes: placed,
          links: drawnLinks.map((link) => ({ link: linkOf(link), curve: curveOf(link), route: routeOf(link) ?? undefined })),
          screenToGraph: toGraph,
          bounds: null,
          centreIds: new Set(),
          hoveredNodeId: null,
          isFaded: () => false,
          isOutsideSelection: () => false,
          labels: fullDetail,
          reportCaption: (_nodeId, box) => {
            names.push(box);
          },
          reportName: (box) => {
            names.push(box);
          },
        });
        paintLinkLabelLayer(ctx, globalScale, placed, drawnLinks, names, true);
      },
    }, caption, formatDate(now), readImagePalette());
    if (canvas === null) {
      toastExportFailed();
      return;
    }
    downloadCanvasAsPng(canvas, graphImageFileName(caption.title, isoDay(now)), (saved) => {
      if (saved) {
        toast({ description: t`Image exported.`, duration: 2000 });
      } else {
        toastExportFailed();
      }
    });
  };

  /**
   * Selection is resolved here rather than through `onNodeClick`, which never fires for a graph
   * painted with `nodeCanvasObject`: force-graph hit-tests against a shadow canvas the custom
   * painter is not linked to, and `nodePointerAreaPaint`, the prop meant to fill it, is declared
   * but read nowhere in `force-graph@1.51`. The node positions are on `graphData`, which the
   * simulation keeps current, so the same answer costs one distance test.
   */
  const attachGraph = (instance: GraphHandle<N, L> | null): void => {
    graphRef.current = instance ?? undefined;
    if (instance === null) {
      return;
    }
    // Registered here, before force-graph's deferred digest runs the warm-up, which an effect may miss.
    const settings = (): typeof forceSettingsRef.current => forceSettingsRef.current;
    instance.d3Force('ring', homeForce<PlacedNode<N>>((node) => (settings().isFree && node.ringRadius !== undefined ? { radius: node.ringRadius } : null), RING_PULL));
    // A node its caller gave a height keeps near it while the graph is arranged in columns, so a grid
    // laid out to fill the card survives the forces.
    instance.d3Force('anchor', homeForce<PlacedNode<N>>((node): Home | null => {
      if (!settings().isFree) {
        return null;
      }
      if (node.ringRadius !== undefined) {
        return { x: node.pinnedX, y: node.pinnedY };
      }
      return settings().inColumns && node.pinnedY !== undefined ? { y: node.pinnedY } : null;
    }, ANCHOR_PULL));
    instance.d3Force('column', homeForce<PlacedNode<N>>((node): Home | null => (settings().isFree && settings().inColumns && node.ringRadius === undefined
      ? { x: columnX(node.level, settings().lastColumn) }
      : null), COLUMN_PULL));
    // In columns, the columns already hold the drawing across, and a hard pull upright would squash them.
    instance.d3Force('gravityX', homeForce<PlacedNode<N>>((node) => (settings().isFree && node.ringRadius === undefined
      ? (settings().inColumns ? { y: 0 } : { x: 0 })
      : null), GRAVITY_X));
    instance.d3Force('gravityY', homeForce<PlacedNode<N>>((node) => (settings().isFree && !settings().inColumns && node.ringRadius === undefined ? { y: 0 } : null), GRAVITY_Y));
    instance.d3Force('cluster', clusterForce<PlacedNode<N>>(
      (node) => (settings().isFree && node.ringRadius === undefined ? settings().dense?.group?.(node) : undefined),
      CLUSTER_PULL,
      () => settings().inColumns,
    ));
    instance.d3Force('weight', weightedPullForce<PlacedNode<N>>((node) => {
      const { isFree: free, inColumns: columns, weight } = settings();
      return free && !columns && node.ringRadius === undefined && weight !== undefined ? weight(node) : 0;
    }, WEIGHT_CENTRE_PULL));
    instance.d3Force('collide', collideForce<PlacedNode<N>>((node): Footprint => {
      const { isFree: free, inColumns: columns, columnGap: gap, footprint: reach, nodeBox: boxOf, dense, captionDepth: depthOf, nameOf: nameFor, weight } = settings();
      if (!free) {
        return { radius: 0 };
      }
      const room = 1 + (columns || weight === undefined ? 0 : WEIGHT_FOOTPRINT_GAIN * weight(node));
      const box = boxOf?.(node);
      if (box === undefined && dense !== undefined && node.ringRadius === undefined) {
        return nameFootprint(reach(node) * room, depthOf?.(node) ?? CAPTION_REACH, nameHalfWidth(nameFor(node)), BOX_MARGIN);
      }
      return box === undefined
        ? { radius: Math.max((reach(node) + COLLIDE_ALLOWANCE) * room, gap / 2) }
        : { halfWidth: box.halfWidth + BOX_MARGIN, halfHeight: Math.max(box.halfHeight + BOX_MARGIN, gap / 2) };
    }, COLLIDE_STRENGTH));
  };

  const placementNow = (): Placement => ({
    held: new Set(heldIdsRef.current),
    at: new Map(graphData.nodes.map((node) => [node.id, { x: node.x, y: node.y, fx: node.fx, fy: node.fy }])),
  });
  const restorePlacement = (placement: Placement): void => {
    stopGlide();
    for (const node of graphData.nodes) {
      const was = placement.at.get(node.id);
      if (was !== undefined) {
        Object.assign(node, was, { vx: 0, vy: 0 });
      }
    }
    heldIdsRef.current = new Set(placement.held);
    if (focusMemoryRef.current === null) {
      saveArrangement();
    }
    graphRef.current?.d3ReheatSimulation();
  };
  /** Records the move about to happen: its redo gives back the places it leaves the nodes in once they rest. */
  const recordPlacement = (label: string, before: Placement = placementNow()): void => {
    let after: Placement | null = null;
    history.record({
      label,
      undo: () => {
        after = placementNow();
        restorePlacement(before);
      },
      redo: () => {
        if (after !== null) {
          restorePlacement(after);
        }
      },
    });
  };

  /**
   * Lets go of every pin, the shared arrangement's for nodes this drawing leaves out included, saves
   * the arrangement empty for everyone and lays the drawing out again. Undo puts every pin back.
   */
  const releaseAll = (): void => {
    const before = placementNow();
    const savedBefore = savedRef.current;
    history.record({
      label: t`release the nodes`,
      undo: () => {
        savedRef.current = savedBefore;
        restorePlacement(before);
      },
      redo: () => releaseAllRef.current(),
    });
    zoomedByHandRef.current = false;
    viewByHandRef.current = false;
    restoredViewRef.current = undefined;
    letGo(graphData.nodes, heldIdsRef.current);
    heldIdsRef.current = new Set();
    if (isLayered) {
      setRelayoutSignal((signal) => signal + 1);
    } else {
      glide(graphData.nodes, drawnPositions(graphData.nodes));
    }
    if (draggable && arrangement !== undefined) {
      pendingSaveRef.current = null;
      flushSave();
      savedRef.current = [];
      savedSignatureRef.current = positionsSignature([]);
      arrangement.onReset();
    }
  };

  const releaseAllRef = useRef(releaseAll);
  useEffect(() => {
    releaseAllRef.current = releaseAll;
  });

  const loopTagAt = (point: Point): LoopTag | undefined =>
    loopTagsRef.current.find((tag) => !isFaded(tag.linkId) && boxContains(tag.box, point));

  const nodeUnder = (point: Point): PlacedNode<N> | undefined => {
    const zoom = graphRef.current?.zoom() ?? 1;
    return nodeHitAt(
      drawnData.nodes,
      captionsRef.current,
      point,
      (node) => hitReach(nodeReach(node), minNodeHitPx?.(node) ?? 0, zoom),
      (candidate) => !isFaded(candidate.id),
    );
  };

  /** In pixels of the container, which the canvas fills from its corner. */
  const drawableNodeAt = (point: Point, fromId: string | null): string | null => {
    const graph = graphRef.current;
    const node = graph === undefined ? undefined : nodeUnder(graph.screen2GraphCoords(point.x, point.y));
    if (node === undefined || linkDrawing === undefined) {
      return null;
    }
    if (fromId === null) {
      return linkDrawing.canStartAt(node) ? node.id : null;
    }
    const from = drawnData.nodes.find((candidate) => candidate.id === fromId);
    return from !== undefined && node.id !== fromId && linkDrawing.canEndAt(from, node) ? node.id : null;
  };

  const screenDiscOf = (id: string): ScreenDisc | null => {
    const graph = graphRef.current;
    const node = drawnData.nodes.find((candidate) => candidate.id === id);
    if (graph === undefined || node === undefined) {
      return null;
    }
    const { x, y } = graph.graph2ScreenCoords(node.x ?? 0, node.y ?? 0);
    return { x, y, radius: nodeReach(node) * graph.zoom() };
  };

  const linkDraft = useLinkDrawGesture({
    containerRef,
    enabled: linkDrawing !== undefined,
    editMode: drawsLinksByHand,
    nodeAt: drawableNodeAt,
    discOf: screenDiscOf,
    onDraw: (fromId, toId) => linkDrawing?.onDraw(fromId, toId),
    onLeftGestureEnd: () => {
      draggedRef.current = true;
    },
  });

  const hitAtPoint = (clientX: number, clientY: number): CanvasHit<N, L> | null => {
    const graph = graphRef.current;
    const container = containerRef.current;
    if (graph === undefined || container === null) {
      return null;
    }
    const bounds = container.getBoundingClientRect();
    const point = graph.screen2GraphCoords(clientX - bounds.left, clientY - bounds.top);
    const node = nodeUnder(point);
    if (node !== undefined) {
      return { kind: 'node', node };
    }
    const target = targetsRef.current.find((candidate) => boxContains(candidate.box, point));
    const targetLink = target === undefined || isFaded(target.linkId) ? undefined : currentLinks.get(target.linkId);
    if (targetLink !== undefined) {
      return { kind: 'link', link: targetLink };
    }
    const tag = loopTagAt(point);
    const tagLink = tag === undefined ? undefined : currentLinks.get(tag.linkId);
    if (tagLink !== undefined && isSelectableLink?.(tagLink) === true) {
      return { kind: 'link', link: tagLink };
    }
    if (isSelectableLink === undefined) {
      return null;
    }
    const reach = EDGE_HIT_PX / graph.zoom();
    let nearest: { link: L, distance: number } | null = null;
    for (const placed of drawnData.links) {
      const link = linkOf(placed);
      const curves = isSelectableLink(link) && !isFaded(placed.id) ? curvesOf(placed).map(({ curve }) => curve) : [];
      const segments = curves.length === 1 ? routeOf(placed)?.segments ?? curves : curves;
      const distance = Math.min(Number.POSITIVE_INFINITY, ...segments.map((segment) => distanceToCurve(segment, point)));
      if (distance <= reach && (nearest === null || distance < nearest.distance)) {
        nearest = { link, distance };
      }
    }
    return nearest === null ? null : { kind: 'link', link: nearest.link };
  };

  const hitAt = (event: MouseEvent<HTMLDivElement> | PointerEvent<HTMLDivElement>): CanvasHit<N, L> | null => hitAtPoint(event.clientX, event.clientY);

  /** A selection the caller's own does not cover any more asks it to let go of its one. */
  const pick = (next: GraphSelection): void => {
    const before = picked;
    setPicked(next);
    if (selectionSize(next) !== selectionSize(before) || [...next.nodeIds, ...next.linkIds].some((id) => !before.nodeIds.has(id) && !before.linkIds.has(id))) {
      history.record({ label: pickLabel(next), undo: () => setPicked(before), redo: () => setPicked(next) });
    }
    if (callerSelection !== null && !isOnly(next, callerSelection) && selection?.onPick === undefined) {
      awaitAnswer();
      onNodeClick(undefined);
    }
  };

  const selectAtPoint = (clientX: number, clientY: number, modifiers: Modifiers): void => {
    const hit = hitAtPoint(clientX, clientY);
    if (selection !== undefined && isAdditiveGesture(modifiers)) {
      if (hit?.kind === 'link') {
        pick(toggleInSelection(drawnPicked, { kind: 'link', id: hit.link.id }));
      } else if (hit?.kind === 'node' && isPickable(hit.node)) {
        pick(toggleInSelection(drawnPicked, { kind: 'node', id: hit.node.id }));
      }
      return;
    }
    // Back to the caller's own selection, whose answer to the click then mirrors in.
    setPicked(selectionOf(callerSelection));
    awaitAnswer();
    if (hit?.kind === 'link') {
      onLinkClick?.(hit.link);
    } else {
      onNodeClick(hit?.node);
    }
  };

  const selectAt = (event: MouseEvent<HTMLDivElement>): void => {
    // A click in a menu or a dialog portalled out of the graph still bubbles here through React.
    if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) {
      return;
    }
    if (draggedRef.current) {
      draggedRef.current = false;
      return;
    }
    if (IS_MAC && event.ctrlKey) {
      return;
    }
    if (event.detail > 1 && onNodeDoubleClick !== undefined && hitAt(event)?.kind === 'node') {
      return;
    }
    selectAtPoint(event.clientX, event.clientY, event);
  };

  const expandAt = (event: MouseEvent<HTMLDivElement>): void => {
    const hit = onNodeDoubleClick === undefined ? null : hitAt(event);
    if (hit?.kind === 'node' && isInteractiveNode?.(hit.node) !== false) {
      onNodeDoubleClick?.(hit.node);
    }
  };

  /** The hit a pointer can act on: a node the caller keeps out of reach counts as nothing. */
  const reachableHit = (clientX: number, clientY: number): CanvasHit<N, L> | null => {
    const anyHit = hitAtPoint(clientX, clientY);
    return anyHit?.kind === 'node' && isInteractiveNode?.(anyHit.node) === false ? null : anyHit;
  };

  const cursorOver = (hit: CanvasHit<N, L> | null): string => pointerCursor({
    hit: hit?.kind ?? null,
    draggable: canDrag,
    dragging: gripRef.current === 'drag',
    panning: gripRef.current === 'pan',
    drawsLink: linkDraft !== null || (drawsLinksByHand && hit?.kind === 'node' && linkDrawing.canStartAt(hit.node)),
    gesture: tool,
  });

  const refreshCursor = (clientX: number, clientY: number): void => {
    const canvas = containerRef.current?.querySelector('canvas');
    if (canvas !== null && canvas !== undefined) {
      canvas.style.cursor = cursorOver(reachableHit(clientX, clientY));
    }
  };
  useEffect(() => {
    refreshCursorRef.current = refreshCursor;
  });

  /** On the canvas itself, whose own cursor rule an ancestor's would not override. */
  const pointAt = (event: PointerEvent<HTMLDivElement>): void => {
    const press = pressRef.current;
    if (tool === null && press !== null && event.buttons !== 0 && Math.hypot(event.clientX - press.x, event.clientY - press.y) > PAN_THRESHOLD_PX) {
      viewByHandRef.current = true;
    }
    const container = containerRef.current;
    const canvas = container?.querySelector('canvas');
    if (container === null || canvas === null || canvas === undefined) {
      return;
    }
    const bounds = container.getBoundingClientRect();
    pointerRef.current = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    const graph = graphRef.current;
    const tag = graph === undefined ? undefined : loopTagAt(graph.screen2GraphCoords(pointerRef.current.x, pointerRef.current.y));
    if (graph === undefined || tag === undefined) {
      setLoopHint(null);
    } else {
      const spot = graph.graph2ScreenCoords(tag.box.x, tag.box.y);
      setLoopHint((previous) => (previous?.linkId === tag.linkId ? previous : { linkId: tag.linkId, ...spot }));
    }
    const hit = reachableHit(event.clientX, event.clientY);
    canvas.style.cursor = cursorOver(hit);
    const pointed = hit?.kind === 'node' ? hit.node.id : null;
    setPointedNodeId((previous) => (previous === pointed ? previous : pointed));
    const pointedLink = hit?.kind === 'link' ? hit.link.id : null;
    setPointedLinkId((previous) => (previous === pointedLink ? previous : pointedLink));
    if (pressingRef.current || event.buttons !== 0 || openMenu !== null) {
      return;
    }
    if (hit?.kind === 'node') {
      restOn(hit.node.id);
    } else {
      leaveCard();
    }
  };

  const openMenuOn = (target: MenuTarget, x: number, y: number, returnFocus: HTMLElement | null): void => {
    closeCard();
    setOpenMenu({ target, x, y, returnFocus });
  };

  const nodeTarget = (node: PlacedNode<N>): MenuTarget => ({ kind: 'node', nodeId: node.id, pinned: draggable && heldIdsRef.current.has(node.id) });

  /** A node without a menu of its caller's opens none, and a link one only where a click on it opens something. */
  const openMenuAtPoint = (clientX: number, clientY: number): void => {
    const container = containerRef.current;
    if (container === null) {
      return;
    }
    const hit = hitAtPoint(clientX, clientY);
    const bounds = container.getBoundingClientRect();
    const x = clientX - bounds.left;
    const y = clientY - bounds.top;
    if (hit?.kind === 'node') {
      if (nodeMenu !== undefined && nodeMenu(hit.node) !== null) {
        openMenuOn(nodeTarget(hit.node), x, y, null);
      }
      return;
    }
    openMenuOn(hit?.kind === 'link' && onLinkClick !== undefined ? { kind: 'link', linkId: hit.link.id } : { kind: 'canvas' }, x, y, null);
  };
  useEffect(() => {
    openMenuAtPointRef.current = openMenuAtPoint;
  });

  /**
   * On the document, where a release off the canvas lands. The menu opens on the release because the
   * browser fires its own menu event on the press on some systems and on the release on others.
   */
  useEffect(() => {
    const movedFromPress = (event: globalThis.PointerEvent): number => {
      const press = rightPressRef.current;
      return press === null ? 0 : Math.hypot(event.clientX - press.x, event.clientY - press.y);
    };
    const onMove = (event: globalThis.PointerEvent): void => {
      const press = rightPressRef.current;
      if (press !== null && !press.dragged && movedFromPress(event) > CONTEXT_MENU_MOVE_TOLERANCE) {
        press.dragged = true;
      }
    };
    const onUp = (event: globalThis.PointerEvent): void => {
      const press = rightPressRef.current;
      if (event.button !== 2 || press === null) {
        return;
      }
      rightPressRef.current = null;
      if (!press.dragged && movedFromPress(event) <= CONTEXT_MENU_MOVE_TOLERANCE) {
        openMenuAtPointRef.current(event.clientX, event.clientY);
      }
    };
    document.addEventListener('pointermove', onMove, true);
    document.addEventListener('pointerup', onUp, true);
    return () => {
      document.removeEventListener('pointermove', onMove, true);
      document.removeEventListener('pointerup', onUp, true);
    };
  }, []);

  /**
   * The browser's own menu never opens over the canvas. A macOS Control click and a long press on a
   * touch screen report the left button, and open ours here, since they have no right release.
   */
  const openMenuOnCanvas = (event: MouseEvent<HTMLDivElement>): void => {
    if (!(event.target instanceof HTMLCanvasElement)) {
      return;
    }
    event.preventDefault();
    if (event.button !== 2) {
      openMenuAtPoint(event.clientX, event.clientY);
    }
  };

  const openMenuFromItem = (nodeId: string, item: EventTarget): void => {
    const graph = graphRef.current;
    const node = drawnData.nodes.find((candidate) => candidate.id === nodeId);
    if (graph === undefined || node === undefined || nodeMenu === undefined || nodeMenu(node) === null) {
      return;
    }
    const onScreen = graph.graph2ScreenCoords(node.x ?? 0, node.y ?? 0);
    openMenuOn(nodeTarget(node), onScreen.x, onScreen.y + nodeReach(node) * graph.zoom() + KEYBOARD_MENU_GAP, item instanceof HTMLElement ? item : null);
  };

  const openMenuOnKey = (event: KeyboardEvent<HTMLUListElement>): void => {
    const nodeId = nodeItemIdOf(event.target);
    if (nodeId === null || !(event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey))) {
      return;
    }
    event.preventDefault();
    openMenuFromItem(nodeId, event.target);
  };

  /** The context-menu key of some systems reaches the page as this event alone, once released. */
  const openMenuOnItemContextMenu = (event: MouseEvent<HTMLUListElement>): void => {
    const nodeId = nodeItemIdOf(event.target);
    if (nodeId === null || nodeMenu === undefined) {
      return;
    }
    event.preventDefault();
    openMenuFromItem(nodeId, event.target);
  };

  const togglePin = (nodeId: string, pinned: boolean): void => {
    const node = drawnData.nodes.find((candidate) => candidate.id === nodeId);
    if (node === undefined) {
      return;
    }
    const name = namesOf(new Set([nodeId]));
    recordPlacement(pinned ? t`unpin ${name}` : t`pin ${name}`);
    if (pinned) {
      letGo([node], new Set([nodeId]));
      heldIdsRef.current = new Set([...heldIdsRef.current].filter((id) => id !== nodeId));
      if (isLayered) {
        setRelayoutSignal((signal) => signal + 1);
      } else {
        glide(graphData.nodes, drawnPositions(graphData.nodes));
      }
    } else {
      node.fx = node.x;
      node.fy = node.y;
      heldIdsRef.current = new Set([...heldIdsRef.current, nodeId]);
    }
    saveArrangement();
  };

  const copyName = (name: string): void => {
    navigator.clipboard.writeText(name).then(
      () => toast({ description: t`Name copied.`, duration: 2000 }),
      () => undefined,
    );
  };

  const stepZoom = (factor: number): void => {
    const graph = graphRef.current;
    if (graph === undefined) {
      return;
    }
    closeCard();
    zoomedByHandRef.current = true;
    viewByHandRef.current = true;
    restoredViewRef.current = undefined;
    graph.zoom(clampZoom(graph.zoom() * factor, lowestZoom), reducedMotion ? 0 : ZOOM_STEP_MS);
  };

  const markedNode = drawnData.nodes.find((node) => node.id === markedNodeId);
  const centreOnMarked = (): void => {
    const graph = graphRef.current;
    if (graph === undefined || markedNode === undefined) {
      return;
    }
    closeCard();
    zoomedByHandRef.current = true;
    viewByHandRef.current = true;
    restoredViewRef.current = undefined;
    applyFrame(graph, closeFrameOf(markedNode, graph.zoom()), zoomMs);
  };

  /** What "select all", its counter and the inverse agree on: faded nodes are out of the pointer's reach, so out of every selection. */
  const pickableIds = (): Array<string> => drawnData.nodes.filter((node) => isPickable(node) && !isFaded(node.id)).map((node) => node.id);
  const selectableLinkIds = (): Array<string> => drawnData.links.filter((placed) => !isFaded(placed.id)).map((placed) => placed.id);

  const endIdOf = (end: string | PlacedNode<N>): string => (typeof end === 'string' ? end : end.id);

  /** One link further at each call, from `from` or the selection; a selection of links alone grows from their ends. */
  const selectNeighbours = (from?: ReadonlySet<string>): void => {
    const drawnLinks = drawnData.links.map((placed) => ({ source: endIdOf(placed.source), target: endIdOf(placed.target) }));
    const seeds = new Set(from ?? drawnPicked.nodeIds);
    for (const placed of drawnData.links) {
      if (drawnPicked.linkIds.has(placed.id)) {
        seeds.add(endIdOf(placed.source));
        seeds.add(endIdOf(placed.target));
      }
    }
    const pickable = new Set(pickableIds());
    pick(withNodes(EMPTY_SELECTION, [...withNeighbours(seeds, drawnLinks)].filter((id) => pickable.has(id)), false));
  };

  const typeOf = (node: N): { id: string, label: string } | null => selection?.nodeType?.(node) ?? null;
  const types = ((): Array<SelectionType> => {
    const counted = new Map<string, SelectionType>();
    for (const node of drawnData.nodes) {
      const type = isPickable(node) && !isFaded(node.id) ? typeOf(node) : null;
      if (type !== null) {
        counted.set(type.id, { ...type, count: (counted.get(type.id)?.count ?? 0) + 1 });
      }
    }
    return [...counted.values()].sort((first, second) => second.count - first.count || first.label.localeCompare(second.label));
  })();

  const selectType = (typeId: string): void =>
    pick(withNodes(EMPTY_SELECTION, drawnData.nodes.filter((node) => isPickable(node) && !isFaded(node.id) && typeOf(node)?.id === typeId).map((node) => node.id), false));

  const selectAll = (): void => pick(withNodes(EMPTY_SELECTION, pickableIds(), false));

  /** Carriers folded into a group or faded by a filter are not drawn to be picked, so they are left out. */
  const selectCarriers = (nodeIds: ReadonlyArray<string>): void => {
    const pickable = new Set(pickableIds());
    pick(withNodes(EMPTY_SELECTION, nodeIds.filter((id) => pickable.has(id)), false));
  };

  const selectAllLinks = (): void => pick({
    nodeIds: new Set(),
    linkIds: new Set(selectableLinkIds()),
  });

  const invertSelection = (): void => pick(withNodes(EMPTY_SELECTION, invertedNodes(pickableIds(), drawnPicked.nodeIds), false));

  const clearSelection = (): void => pick(EMPTY_SELECTION);

  const pathCandidates = ((): readonly [string, string] | null => {
    const [first, second, ...rest] = drawnPicked.nodeIds;
    return first === undefined || second === undefined || rest.length > 0 ? null : [first, second];
  })();
  const shortestPathReason = highlightedPath !== null || pathCandidates !== null ? undefined : t`Select exactly two nodes first`;
  /** Whether the key or the button did something: two nodes that are not connected say so instead. */
  const toggleShortestPath = (): boolean => {
    if (highlightedPath !== null) {
      setPathEnds(null);
      return true;
    }
    if (pathCandidates === null) {
      return false;
    }
    if (pathOf(pathCandidates) === null) {
      toast({ description: t`These two nodes are not connected in this graph.`, duration: 2000 });
    } else {
      setPathEnds(pathCandidates);
    }
    return true;
  };

  const linksOfPicked = (which: LinksOfNodes): Set<string> => linksOfNodes(drawnPicked.nodeIds, followableLinks, which);
  const applyLinkChoice = (which: LinksOfNodes | 'deselect'): void => {
    const touching = linksOfNodes(drawnPicked.nodeIds, followableLinks, which === 'deselect' ? 'all' : which);
    const linkIds = which === 'deselect' ? [...drawnPicked.linkIds].filter((id) => !touching.has(id)) : [...drawnPicked.linkIds, ...touching];
    pick({ nodeIds: drawnPicked.nodeIds, linkIds: new Set(linkIds) });
  };

  const writeHidden = (ids: ReadonlySet<string>): void => {
    setHidden({ key: hiddenKey, ids: new Set(ids) });
    writeHiddenIds(hiddenKey, ids);
  };

  const hideNodes = (ids: ReadonlySet<string>): void => {
    if (ids.size === 0) {
      return;
    }
    const before = ownHiddenIds;
    const drawnIds = drawnData.nodes.map((node) => node.id);
    const drawnEnds = drawnData.links.map((link) => ({ source: linkEndId(link.source), target: linkEndId(link.target) }));
    const roots = focused === null ? hideRoots : focused.centreIds;
    const queried = roots === undefined && fromQuery !== undefined ? drawnData.nodes.filter(fromQuery).map((node) => node.id) : undefined;
    const stranded = roots !== undefined
      ? strandedBy(ids, roots, drawnIds, drawnEnds)
      : (queried === undefined ? new Set<string>() : orphanedBy(ids, queried, drawnIds, drawnEnds));
    const after = new Set([...ownHiddenIds, ...ids, ...stranded]);
    writeHidden(after);
    const names = namesOf(ids);
    const strandedCount = stranded.size;
    const label = strandedCount === 0
      ? t`hide ${names}`
      : plural(strandedCount, { one: `hide ${names} and # node hanging on it`, other: `hide ${names} and # nodes hanging on it` });
    // A gesture's steps join under the first one's label, so the hide records before the selection clears.
    history.record({ label, undo: () => writeHidden(before), redo: () => writeHidden(after) });
    pick(EMPTY_SELECTION);
  };

  const hideSelection = (): void => hideNodes(drawnPicked.nodeIds);

  const showHidden = (): void => {
    const before = ownHiddenIds;
    const legendHidden = legendRowsHidden(toolbar?.legend);
    writeHidden(new Set());
    toolbar?.legend?.onShowHidden?.();
    history.record({
      label: t`show the hidden nodes`,
      undo: () => {
        writeHidden(before);
        showLegendRowsAgain(() => latestToolbar()?.legend, legendHidden);
      },
      redo: () => {
        writeHidden(new Set());
        latestToolbar()?.legend?.onShowHidden?.();
      },
    });
  };

  /** Shapes are drawn on the screen, so each node is tested where it is painted. */
  const selectInShape = (drawn: SelectionShape, modifiers: Modifiers): void => {
    const graph = graphRef.current;
    if (graph === undefined) {
      return;
    }
    const rectangle = drawn.kind === 'box' ? rectangleOf(drawn.from, drawn.to) : null;
    const inside = drawnData.nodes.filter((node) => {
      if (!isPickable(node)) {
        return false;
      }
      const onScreen = graph.graph2ScreenCoords(node.x ?? 0, node.y ?? 0);
      return rectangle === null ? drawn.kind === 'lasso' && pointInPolygon(drawn.points, onScreen) : pointInRectangle(rectangle, onScreen);
    });
    pick(withNodes(drawnPicked, inside.map((node) => node.id), isAdditiveGesture(modifiers)));
  };

  const frameNodes = (framed: Array<PlacedNode<N>>): void => {
    const graph = graphRef.current;
    if (graph === undefined || framed.length === 0) {
      return;
    }
    const container = containerRef.current;
    const frame = frameBoxes(framed.map((node) => fitBoxFor(node)), size, container === null ? [] : panelsOver(container), {
      padding: FIT_MARGIN,
      minZoom: lowestZoom,
      maxZoom: MAX_SELECTION_ZOOM,
      boxScale: textScaleAt,
    });
    if (frame === null) {
      return;
    }
    zoomedByHandRef.current = true;
    viewByHandRef.current = true;
    restoredViewRef.current = undefined;
    applyFrame(graph, frame, zoomMs);
  };

  const frameSelection = (): void => {
    const framed = drawnData.nodes.filter((node) => drawnPicked.nodeIds.has(node.id));
    for (const placed of drawnData.links) {
      if (drawnPicked.linkIds.has(placed.id) && typeof placed.source !== 'string' && typeof placed.target !== 'string') {
        framed.push(placed.source, placed.target);
      }
    }
    frameNodes(framed);
  };

  /** The nodes a reading lists that the pointer could pick: drawn, selectable and not faded. */
  const readingIds = (reading: ColumnGraphReading): Array<string> => {
    const listed = new Set(reading.nodeIds);
    return drawnData.nodes.filter((node) => listed.has(node.id) && isPickable(node) && !isFaded(node.id)).map((node) => node.id);
  };

  const selectReading = (reading: ColumnGraphReading): void => {
    const ids = readingIds(reading);
    const next = withNodes(EMPTY_SELECTION, ids, false);
    pick(next);
    setFadingSelection(next);
    frameNodes(drawnData.nodes.filter((node) => next.nodeIds.has(node.id)));
  };

  const paintPicked = (ctx: CanvasRenderingContext2D, globalScale: number): void => {
    if (selectionSize(drawnPicked) === 0) {
      return;
    }
    const accent = readCanvasColor('--fds-color-filigran-brand-primary', '#0079a8');
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.lineCap = 'round';
    ctx.globalAlpha = PICKED_LINK_ALPHA;
    ctx.lineWidth = Math.max(PICKED_LINK_WIDTH, PICKED_LINK_WIDTH / globalScale);
    for (const placed of drawnData.links) {
      const curves = drawnPicked.linkIds.has(placed.id) && !isElement(callerSelection, 'link', placed.id) ? curvesOf(placed) : [];
      for (const { curve } of curves) {
        ctx.beginPath();
        ctx.moveTo(curve.start.x, curve.start.y);
        ctx.bezierCurveTo(curve.c1.x, curve.c1.y, curve.c2.x, curve.c2.y, curve.end.x, curve.end.y);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = PICKED_HALO_ALPHA;
    ctx.lineWidth = HALO_WIDTH;
    for (const node of drawnData.nodes) {
      if (drawnPicked.nodeIds.has(node.id) && !isElement(callerSelection, 'node', node.id)) {
        ctx.beginPath();
        ctx.arc(node.x ?? 0, node.y ?? 0, nodeReach(node) + HALO_GAP, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  };

  /** The node the keyboard is on is brought into view, as a node selected from outside the canvas is. */
  /**
   * Raised by a key that moves the keyboard, and only by one: the focus coming back to the list, as
   * it does when a dialog closes, must not move the view under the pointer.
   */
  const followCursorRef = useRef(false);
  useEffect(() => {
    const graph = graphRef.current;
    const container = containerRef.current;
    const node = drawnData.nodes.find((candidate) => candidate.id === cursorNodeId);
    const follows = followCursorRef.current;
    followCursorRef.current = false;
    if (!follows || graph === undefined || container === null || node === undefined) {
      return;
    }
    const onScreen = graph.graph2ScreenCoords(node.x ?? 0, node.y ?? 0);
    const inView = onScreen.x >= FOLLOW_MARGIN && onScreen.x <= container.clientWidth - FOLLOW_MARGIN
      && onScreen.y >= FOLLOW_MARGIN && onScreen.y <= container.clientHeight - FOLLOW_MARGIN;
    if (!inView) {
      zoomedByHandRef.current = true;
      restoredViewRef.current = undefined;
      graph.centerAt(node.x ?? 0, node.y ?? 0, zoomMs);
    }
  }, [cursorNodeId, drawnData, zoomMs]);

  const listItems = (): Array<HTMLElement> => (listRef.current === null ? [] : [...listRef.current.querySelectorAll<HTMLElement>(LIST_ITEMS)]);

  /** One tab stop for the whole list, on the item the keyboard was last on: the arrows move inside it. */
  useEffect(() => {
    const items = listRef.current === null ? [] : [...listRef.current.querySelectorAll<HTMLElement>(LIST_ITEMS)];
    if (listStopRef.current === null || !items.includes(listStopRef.current)) {
      listStopRef.current = items.at(0) ?? null;
    }
    for (const item of items) {
      const stop = item === listStopRef.current ? '0' : '-1';
      if (item.getAttribute('tabindex') !== stop) {
        item.setAttribute('tabindex', stop);
      }
    }
  });

  const onListFocus = (event: FocusEvent<HTMLUListElement>): void => {
    if (event.target instanceof HTMLElement && event.target.matches(LIST_ITEMS)) {
      listStopRef.current = event.target;
    }
    setCursor(itemElementOf(event.target));
  };

  const onListBlur = (event: FocusEvent<HTMLUListElement>): void => {
    if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
      setCursor(null);
    }
  };

  /** Enter and Space click the item, which selects it as a click on the canvas does; with Shift, they add it. */
  const onListKeyDown = (event: KeyboardEvent<HTMLUListElement>): void => {
    openMenuOnKey(event);
    if (event.defaultPrevented || !(event.target instanceof HTMLElement)) {
      return;
    }
    const items = listItems();
    const index = items.indexOf(event.target);
    const next = index < 0 || event.altKey || event.ctrlKey || event.metaKey ? null : listIndexAfter(event.key, index, items.length);
    if (next !== null) {
      event.preventDefault();
      followCursorRef.current = true;
      items[next].focus({ preventScroll: true });
      return;
    }
    const element = itemElementOf(event.target);
    if (selection === undefined || element === null || !event.shiftKey || (event.key !== 'Enter' && event.key !== ' ')) {
      return;
    }
    event.preventDefault();
    const node = element.kind === 'node' ? drawnData.nodes.find((candidate) => candidate.id === element.id) : undefined;
    if (element.kind === 'link' || (node !== undefined && isPickable(node))) {
      pick(toggleInSelection(drawnPicked, element));
    }
  };

  const centreOn = (target: PlacedNode<N> | undefined): boolean => {
    const graph = graphRef.current;
    if (graph === undefined || target === undefined) {
      return false;
    }
    zoomedByHandRef.current = true;
    viewByHandRef.current = true;
    restoredViewRef.current = undefined;
    applyFrame(graph, closeFrameOf(target, graph.zoom()), zoomMs);
    return true;
  };

  const locate = (): boolean => centreOn(
    drawnData.nodes.find((node) => node.id === cursorNodeId)
      ?? drawnData.nodes.find((node) => drawnPicked.nodeIds.has(node.id))
      ?? drawnData.nodes.find((node) => isElement(callerSelection, 'node', node.id)),
  );

  /** Every node the search reads, the hidden ones and those a filter fades included, so it can say where a match is. */
  const searchCandidates = (): Array<SearchCandidate> => givenNodes.map((node) => ({
    id: node.id,
    name: nameOf(node),
    typeLabel: typeOf(node)?.label ?? '',
    state: hiddenIds.has(node.id) ? 'hidden' : (isFaded(node.id) ? 'faded' : 'drawn'),
  }));

  const searchSelect = (ids: ReadonlyArray<string>): void => {
    const matched = new Set(ids);
    const drawn = drawnData.nodes.filter((node) => matched.has(node.id));
    const selectable = drawn.filter((node) => isPickable(node)).map((node) => node.id);
    if (selection !== undefined && selectable.length > 0) {
      const next = withNodes(EMPTY_SELECTION, selectable, false);
      pick(next);
      setFadingSelection(next);
      searchPickRef.current = next;
    } else {
      searchPickRef.current = null;
    }
    frameNodes(drawn);
  };

  const searchLocate = (id: string): void => {
    centreOn(drawnData.nodes.find((node) => node.id === id));
  };

  const searchHoldsSelection = (): boolean => searchPickRef.current === null || searchPickRef.current === picked;

  const searchClear = (): void => {
    if (searchPickRef.current !== null && searchPickRef.current === picked) {
      pick(EMPTY_SELECTION);
    }
    searchPickRef.current = null;
  };

  /**
   * From the keyboard, on the element the keyboard is on, else the one under the pointer or the one
   * selected; the graph's own menu when there is none. Its item in the list answers the key itself.
   */
  const openKeyboardMenu = (): boolean => {
    const active = document.activeElement;
    const list = listRef.current;
    if (active !== null && list !== null && list.contains(active)) {
      return false;
    }
    const callerNodeId = callerSelection !== null && callerSelection.kind === 'node' ? callerSelection.id : null;
    const nodeId = cursorNodeId ?? card?.id ?? [...drawnPicked.nodeIds].at(0) ?? callerNodeId;
    const node = drawnData.nodes.find((candidate) => candidate.id === nodeId);
    const returnFocus = active instanceof HTMLElement ? active : document.body;
    if (node !== undefined && nodeMenu !== undefined && nodeMenu(node) !== null) {
      openMenuFromItem(node.id, returnFocus);
    } else {
      openMenuOn({ kind: 'canvas' }, size.width / 2, size.height / 2, returnFocus);
    }
    return true;
  };

  /**
   * The list takes the keyboard on the element the reader is on, the one under the pointer or the one
   * selected, else at the end the key moves towards. Its items are out of sight, so focusing one never
   * scrolls the page.
   */
  const enterList = (fromEnd: boolean): boolean => {
    const items = listItems();
    const callerNodeId = callerSelection !== null && callerSelection.kind === 'node' ? callerSelection.id : null;
    const startId = cursor?.id ?? card?.id ?? [...drawnPicked.nodeIds].at(0) ?? callerNodeId ?? callerSelection?.id;
    const start = items.findIndex((item) => itemElementOf(item)?.id === startId);
    const index = start >= 0 ? start : (fromEnd ? items.length - 1 : 0);
    const item = items.at(index);
    followCursorRef.current = true;
    item?.focus({ preventScroll: true });
    return item !== undefined;
  };
  const enterListRef = useRef(enterList);
  useEffect(() => {
    enterListRef.current = enterList;
  });

  /** What had the focus when the shortcuts opened: a menu item, which the menu's closing removes, is no place to return to. */
  const shortcutsOpenerRef = useRef<Element | null>(null);

  const openShortcuts = (): void => {
    shortcutsOpenerRef.current = document.activeElement;
    sizeFrozenRef.current = true;
    setShortcutsOpen(true);
  };

  /** The control that opened the shortcuts, else the toolbar's tab stop, for an item of More actions. */
  const returnFocusFromShortcuts = (): void => {
    const opener = shortcutsOpenerRef.current;
    shortcutsOpenerRef.current = null;
    const toolbarStop = toolbarRef.current?.querySelector<HTMLElement>('[role="toolbar"] [tabindex="0"]');
    const target = opener instanceof HTMLElement && opener.isConnected && opener !== document.body ? opener : toolbarStop;
    target?.focus({ preventScroll: true });
  };

  const closeShortcuts = (): void => {
    setShortcutsOpen(false);
    setTimeout(() => {
      sizeFrozenRef.current = false;
    }, DIALOG_SETTLE_MS);
  };

  /** Whether the key did something, which then keeps it from the page. */
  const runShortcut = (shortcut: GraphShortcut): boolean => {
    const graph = graphRef.current;
    const hasPicked = selectionSize(drawnPicked) > 0;
    switch (shortcut) {
      case 'fit':
        if (graph !== undefined) {
          fitWhole(graph, zoomMs);
        }
        return true;
      case 'fitSelection':
        if (hasPicked) {
          frameSelection();
        }
        return hasPicked;
      case 'zoomIn':
        stepZoom(ZOOM_STEP);
        return true;
      case 'zoomOut':
        stepZoom(1 / ZOOM_STEP);
        return true;
      case 'locate':
        return locate();
      case 'relayout':
        if (draggable && focused === null) {
          releaseAll();
        }
        return draggable && focused === null;
      case 'focus':
        return toggleFocus();
      case 'undo':
        history.undo();
        return true;
      case 'redo':
        history.redo();
        return true;
      case 'search':
        searchRef.current?.focus();
        return true;
      case 'selectNeighbours':
        if (selection !== undefined && hasPicked) {
          selectNeighbours();
        }
        return selection !== undefined && hasPicked;
      case 'hide':
        hideSelection();
        return selection !== undefined && drawnPicked.nodeIds.size > 0;
      case 'showHidden':
        showHidden();
        return selection !== undefined && hiddenCount > 0;
      case 'shortestPath':
        return selection !== undefined && toggleShortestPath();
      case 'selectAll':
        if (selection !== undefined) {
          selectAll();
        }
        return selection !== undefined;
      case 'fullScreen':
        onToggleFullScreen();
        return true;
      case 'legend':
        if (hasLegend && !legendFoldedByPanel) {
          storeLegendVisible(!legendVisible);
        }
        return hasLegend && !legendFoldedByPanel;
      case 'escape':
        if (tool !== null) {
          if (selection !== undefined && focusMemoryRef.current === null && (hasPicked || callerSelection !== null)) {
            pick(EMPTY_SELECTION);
          } else {
            setTool(null);
          }
          return true;
        }
        // The selection's highlight is what the reader sees fade first, so it goes before the focus.
        if (selection !== undefined && (hasPicked || callerSelection !== null)) {
          pick(EMPTY_SELECTION);
          // A caller listening to `onPick` keeps its own selection, and its panel, unless told as a click on the background tells it.
          if (callerSelection !== null && selection.onPick !== undefined) {
            awaitAnswer();
            onNodeClick(undefined);
          }
          return true;
        }
        if (focusMemoryRef.current !== null) {
          leaveFocusByReader();
          return true;
        }
        return false;
      case 'menu':
        return openKeyboardMenu();
      case 'help':
        openShortcuts();
        return true;
      default:
        return false;
    }
  };
  const runShortcutRef = useRef(runShortcut);
  useEffect(() => {
    runShortcutRef.current = runShortcut;
  });

  /**
   * On the document, in its capture phase: a key pressed while the pointer is over the graph reaches
   * the page's body, and an Escape the graph spends on its selection must be marked before the card's
   * own listener, which leaves full screen on it, reads it.
   */
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      const active = document.activeElement;
      const container = containerRef.current;
      const list = listRef.current;
      const toolbarEl = toolbarRef.current;
      const focusedInside = active !== null && ((container !== null && container.contains(active)) || (list !== null && list.contains(active)) || (toolbarEl !== null && toolbarEl.contains(active)));
      // A panel opens under the pointer that selected, so Escape must work from it as well.
      const onPanel = event.key === 'Escape' && [...(container?.parentElement?.querySelectorAll('[data-column-graph-panel]') ?? [])]
        .some((panel) => panel.matches(':hover') || panel.contains(active));
      if ((!pointerInsideRef.current && !focusedInside && !onPanel) || event.defaultPrevented || isTypingTarget(event.target) || isOverlayOpen()) {
        return;
      }
      const modified = event.altKey || event.ctrlKey || event.metaKey || event.shiftKey;
      if (!focusedInside && !modified && listIndexAfter(event.key, 0, 2) !== null) {
        if (enterListRef.current(BACKWARD_KEYS.has(event.key))) {
          event.preventDefault();
        }
        return;
      }
      const shortcut = shortcutOf(event);
      if (shortcut !== null && runShortcutRef.current(shortcut)) {
        event.preventDefault();
        if (shortcut === 'menu') {
          menuKeyAtRef.current = event.timeStamp;
        }
      }
    };
    // The context-menu key also raises the browser's own menu on its release.
    const onContextMenu = (event: globalThis.MouseEvent): void => {
      if (event.timeStamp - menuKeyAtRef.current < MENU_KEY_WINDOW_MS) {
        event.preventDefault();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('contextmenu', onContextMenu, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('contextmenu', onContextMenu, true);
    };
  }, []);

  const availableShortcuts = new Set<GraphShortcut>([
    'fit',
    'zoomIn',
    'zoomOut',
    'fullScreen',
    'help',
    'search',
    'focus',
    'escape',
    'undo',
    'redo',
    ...(hasLegend ? ['legend' as const] : []),
    ...(nodeMenu === undefined ? [] : ['menu' as const]),
    ...(draggable ? ['relayout' as const] : []),
    ...(selection === undefined ? [] : ['fitSelection', 'locate', 'selectNeighbours', 'shortestPath', 'selectAll', 'hide', 'showHidden'] as const),
  ]);

  /**
   * The browser's own full screen goes with the card's: the card stays laid over the page where the
   * browser refuses it, and a browser that leaves it by itself (Escape) takes the card out too.
   */
  useEffect(() => {
    if (isFullScreen) {
      if (document.fullscreenEnabled && document.fullscreenElement === null) {
        ownsDocumentFullScreenRef.current = true;
        document.documentElement.requestFullscreen().catch(() => {
          ownsDocumentFullScreenRef.current = false;
        });
      }
      return;
    }
    if (ownsDocumentFullScreenRef.current && document.fullscreenElement !== null) {
      document.exitFullscreen().catch(() => undefined);
    }
    ownsDocumentFullScreenRef.current = false;
  }, [isFullScreen]);
  useEffect(() => {
    const onChange = (): void => {
      if (document.fullscreenElement === null && ownsDocumentFullScreenRef.current) {
        ownsDocumentFullScreenRef.current = false;
        if (isFullScreenRef.current) {
          onToggleFullScreenRef.current();
        }
      }
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      if (ownsDocumentFullScreenRef.current && document.fullscreenElement !== null) {
        ownsDocumentFullScreenRef.current = false;
        document.exitFullscreen().catch(() => undefined);
      }
    };
  }, []);

  /** Faint, under the drawing: the rings a focus arranges the nodes on, each labelled with its distance in links on the ring itself. */
  const paintFocusRings = (ctx: CanvasRenderingContext2D, globalScale: number, held: FocusState<typeof graphData>): void => {
    const surface = readCanvasColor('--fds-bg-elevation-default-layer-1', '#ffffff');
    const ink = readCanvasColor('--fds-text-default-secondary', '#52514e');
    const { radii, unreachableRadius, ringHops } = held.layout;
    ctx.save();
    ctx.globalAlpha = FOCUS_RING_ALPHA;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1 / globalScale;
    ctx.setLineDash([6 / globalScale, 6 / globalScale]);
    for (const radius of [...radii.slice(1), ...(unreachableRadius > 0 ? [unreachableRadius] : [])]) {
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    // eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS font shorthand, not copy
    ctx.font = `500 ${FOCUS_LABEL_PX / globalScale}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    radii.forEach((radius, index) => {
      const ring = ringHops[index];
      if (index === 0 || ring === null || ring === undefined) {
        return;
      }
      const text = plural(ring, { one: '# link', other: '# links' });
      const x = Math.cos(held.labelAngles[index] ?? 0) * radius;
      const y = Math.sin(held.labelAngles[index] ?? 0) * radius;
      const width = ctx.measureText(text).width + FOCUS_PILL_PADDING / globalScale;
      const pillHeight = FOCUS_PILL_HEIGHT / globalScale;
      ctx.globalAlpha = FOCUS_LABEL_ALPHA;
      ctx.beginPath();
      ctx.roundRect(x - width / 2, y - pillHeight / 2, width, pillHeight, pillHeight / 2);
      ctx.fillStyle = surface;
      ctx.fill();
      ctx.globalAlpha = FOCUS_RING_ALPHA;
      ctx.stroke();
      ctx.globalAlpha = FOCUS_LABEL_ALPHA;
      ctx.fillStyle = ink;
      ctx.fillText(text, x, y);
    });
    ctx.restore();
  };

  /**
   * The nodes a focus is centred on, marked by a ring that keeps its size on screen and named whatever
   * the crowding: a surface painting its own names (`paintOverlay`) names them by `view.centreIds`.
   */
  const paintFocusCentres = (ctx: CanvasRenderingContext2D, globalScale: number): void => {
    if (focused === null) {
      return;
    }
    const accent = readCanvasColor('--fds-color-filigran-brand-primary', '#0079a8');
    const surface = readCanvasColor('--fds-bg-elevation-default-layer-1', '#ffffff');
    const ink = readCanvasColor('--fds-text-default-primary', '#0b0b0b');
    const unit = captionUnit(globalScale, true);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const id of focused.centreIds) {
      const node = drawnData.nodes.find((candidate) => candidate.id === id);
      if (node === undefined || node.x === undefined || node.y === undefined) {
        continue;
      }
      const reach = Math.max(nodeReach(node), FOCUS_CENTRE_MIN_PX / globalScale);
      ctx.globalAlpha = 1;
      paintHalo(ctx, node.x, node.y, reach, nodeHalo?.(node)?.corner ?? null, { color: accent, alpha: FOCUS_CENTRE_HALO_ALPHA }, FOCUS_CENTRE_HALO_PX / globalScale);
      if (paintOverlay !== undefined) {
        continue;
      }
      ctx.font = canvasFont('600', LABEL_TEXT * unit);
      const name = fitLabel(ctx, nameOf(node), MAX_LABEL_WIDTH * 1.5 * unit);
      const textHeight = LABEL_TEXT * unit;
      const textWidth = ctx.measureText(name).width;
      const y = node.y + reach + HALO_GAP + textHeight;
      ctx.beginPath();
      ctx.roundRect(node.x - textWidth / 2 - 4 * unit, y - textHeight / 2 - 2 * unit, textWidth + 8 * unit, textHeight + 4 * unit, 4 * unit);
      ctx.fillStyle = surface;
      ctx.fill();
      ctx.fillStyle = ink;
      ctx.fillText(name, node.x, y);
    }
    ctx.restore();
  };

  const paintBelow = (ctx: CanvasRenderingContext2D, globalScale: number): void => {
    if (focused === null) {
      paintUnderlay?.(ctx, globalScale);
    } else {
      paintFocusRings(ctx, globalScale, focused);
    }
    paintPicked(ctx, globalScale);
  };

  const cardNode = card === null ? undefined : drawnData.nodes.find((node) => node.id === card.id);
  const cardContent = cardNode === undefined || nodeCard === undefined ? null : nodeCard(cardNode);
  const cardHasMenu = cardContent !== null && cardNode !== undefined && nodeMenu !== undefined && nodeMenu(cardNode) !== null;
  const cardPlacement = card === null ? null : placeCard(card, size, { width: CARD_WIDTH, height: cardHeight }, CARD_OFFSET);

  const hintLink = loopHint === null ? undefined : drawnData.links.find((placed) => placed.id === loopHint.linkId);
  const endName = (end: string | PlacedNode<N>): string | null => (typeof end === 'string' ? null : (nodeName?.(end) ?? nodeMenu?.(end)?.name ?? null));
  const hintSource = hintLink === undefined ? null : endName(hintLink.source);
  const hintTarget = hintLink === undefined ? null : endName(hintLink.target);
  const loopHintText = hintSource === null || hintTarget === null
    ? t`This link closes a loop.`
    : t`From ${hintSource} to ${hintTarget}: this link closes a loop.`;

  const shownNodeCount = pickableIds().length;
  const shownLinkCount = selectableLinkIds().length;

  const menuTarget = openMenu?.target;
  const menuNode = menuTarget?.kind === 'node' ? drawnData.nodes.find((node) => node.id === menuTarget.nodeId) : undefined;
  /** What expanding the menu's node would add to the focus: its neighbours the depth leaves out. */
  const menuNodeNeighbours = focused === null || menuNode === undefined
    ? []
    : hiddenNeighbours(
      graphData.links.map((placed) => ({ source: linkEndId(placed.source), target: linkEndId(placed.target) })),
      menuNode.id,
      new Set(focused.shown.nodes.map((node) => node.id)),
      focusHops?.passesThrough,
    );
  const nodeMenuShown = menuNode === undefined || nodeMenu === undefined ? null : nodeMenu(menuNode);
  const menuLink = menuTarget?.kind === 'link' ? currentLinks.get(menuTarget.linkId) : undefined;
  /** A node inside a wider selection acts for the whole of it. */
  const menuNodeInPicked = menuNode !== undefined && drawnPicked.nodeIds.has(menuNode.id) && drawnPicked.nodeIds.size > 1;
  const pickedCount = drawnPicked.nodeIds.size;
  const selectionActions = selection?.actions?.([...drawnPicked.nodeIds], { hops: focused?.hops ?? null }) ?? [];
  const selectionActionEntries = selectionActions.map(({ id, label, icon, disabledReason }): MenuEntry => ({ id, label, icon, disabledReason, run: `selection:${id}` }));
  const actsOnSelection = menuNode !== undefined && drawnPicked.nodeIds.has(menuNode.id);
  const nodeSelectionEntries: Array<MenuEntry> = selection === undefined || menuNode === undefined || !isPickable(menuNode) ? [] : [
    {
      id: 'toggle-picked',
      run: 'toggle-picked',
      label: actsOnSelection ? t`Remove from the selection` : t`Add to the selection`,
      icon: <ListChecks className="size-4" />,
    },
    {
      id: 'select-neighbours',
      run: 'select-neighbours',
      label: t`Select the neighbours`,
      icon: <Network className="size-4" />,
      shortcut: 'selectNeighbours',
    },
    {
      id: 'hide',
      run: 'hide',
      label: menuNodeInPicked ? t`Hide the selection (${pickedCount})` : t`Hide`,
      icon: <EyeOff className="size-4" />,
      shortcut: 'hide',
    },
    ...(actsOnSelection ? selectionActionEntries : []),
  ];
  const selectByTypeEntry: MenuEntry = {
    id: 'by-type',
    run: () => undefined,
    label: t`Select by type`,
    icon: <Group className="size-4" />,
    entries: types.map((type) => ({ id: type.id, label: type.label, count: type.count, onSelect: () => selectType(type.id) })),
  };
  const needsNode = drawnPicked.nodeIds.size > 0 ? undefined : t`Select a node first`;
  const selectedLinksOfPicked = [...linksOfPicked('all')].filter((id) => drawnPicked.linkIds.has(id)).length;
  const linkCounts = { all: linksOfPicked('all').size, incoming: linksOfPicked('incoming').size, outgoing: linksOfPicked('outgoing').size };
  const noSuchLink = t`They have no such link`;
  const selectLinksMenu: Array<ToolbarMenuEntry> = [
    {
      id: 'links-all',
      label: t`All their links`,
      icon: <Cable className="size-4" />,
      count: linkCounts.all,
      disabledReason: needsNode ?? (linkCounts.all === 0 ? noSuchLink : undefined),
      onSelect: () => applyLinkChoice('all'),
    },
    {
      id: 'links-incoming',
      label: t`Their incoming links`,
      icon: <ArrowDownToDot className="size-4" />,
      count: linkCounts.incoming,
      disabledReason: needsNode ?? (linkCounts.incoming === 0 ? noSuchLink : undefined),
      onSelect: () => applyLinkChoice('incoming'),
    },
    {
      id: 'links-outgoing',
      label: t`Their outgoing links`,
      icon: <ArrowUpFromDot className="size-4" />,
      count: linkCounts.outgoing,
      disabledReason: needsNode ?? (linkCounts.outgoing === 0 ? noSuchLink : undefined),
      onSelect: () => applyLinkChoice('outgoing'),
    },
    {
      id: 'links-deselect',
      label: t`Deselect their links`,
      icon: <Unlink className="size-4" />,
      count: selectedLinksOfPicked,
      separatorBefore: true,
      disabledReason: needsNode ?? (selectedLinksOfPicked === 0 ? t`None of their links is selected` : undefined),
      onSelect: () => applyLinkChoice('deselect'),
    },
  ];
  const shortestPathLabel = t`Highlight the shortest path between the two selected nodes`;
  const pathEntries: Array<MenuEntry> = [
    {
      id: 'shortest-path',
      run: 'shortest-path',
      label: highlightedPath === null ? shortestPathLabel : t`Stop highlighting the shortest path`,
      icon: <Route className="size-4" />,
      shortcut: 'shortestPath',
      disabledReason: shortestPathReason,
    },
  ];
  const canvasSelectionEntries: Array<MenuEntry> = selection === undefined ? [] : [
    ...(drawnPicked.nodeIds.size !== 1
      ? []
      : [{ id: 'focus-selection', run: 'focus-selection' as const, label: t`Bring the selection to the centre`, icon: <Radar className="size-4" />, shortcut: 'focus' as const }]),
    ...selectionActionEntries,
    { id: 'select-all', run: 'select-all', label: t`Select all`, icon: <SquareDashed className="size-4" />, shortcut: 'selectAll' },
    { id: 'invert', run: 'invert', label: t`Invert the selection`, icon: <Repeat className="size-4" /> },
    selectByTypeEntry,
    ...pathEntries,
    {
      id: 'clear-selection',
      run: 'clear-selection',
      label: t`Clear the selection`,
      icon: <SquareDashedX className="size-4" />,
      shortcut: 'escape',
      disabledReason: selectionSize(drawnPicked) === 0 ? t`Nothing is selected` : undefined,
    },
  ];
  /** The selection comes first for a node inside a wider selection and on the empty canvas, else the element does. */
  const releaseAllCaption = arrangement === undefined ? undefined : t`Pins are shared with everyone`;
  const menuSections = ((): Array<MenuSection> | null => {
    if (menuTarget?.kind === 'node') {
      if (nodeMenuShown === null) {
        return null;
      }
      const { pinned } = menuTarget;
      const element: MenuSection = {
        key: 'element',
        entries: [
          ...nodeMenuShown.actions.map(({ onSelect, ...action }): MenuEntry => ({ ...action, run: onSelect })),
          { id: 'focus', run: 'focus' as const, label: t`Bring to the centre`, icon: <Radar className="size-4" /> },
          ...(focused === null
            ? []
            : [{
              id: 'expand-neighbours',
              run: 'expand-neighbours' as const,
              label: expandNeighboursLabel(menuNodeNeighbours.length),
              icon: <UnfoldHorizontal className="size-4" />,
              disabledReason: menuNodeNeighbours.length === 0 ? t`Every neighbour is drawn` : undefined,
            }]),
          ...(draggable && focused === null
            ? [{
              id: 'pin',
              run: 'pin' as const,
              label: pinned ? t`Unpin` : t`Pin in place`,
              caption: arrangement === undefined ? undefined : t`Pins are shared with everyone`,
              icon: pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />,
            }]
            : []),
          { id: 'copy-name', run: 'copy-name' as const, label: t`Copy the name`, icon: <Copy className="size-4" /> },
        ],
      };
      const ofSelection: MenuSection = {
        key: 'selection',
        entries: [
          ...nodeSelectionEntries,
          ...(actsOnSelection ? [selectByTypeEntry, ...pathEntries] : []),
        ],
      };
      if (ofSelection.entries.length === 0) {
        return [element];
      }
      return menuNodeInPicked ? [ofSelection, element] : [element, ofSelection];
    }
    if (menuTarget?.kind === 'link') {
      return menuLink === undefined || onLinkClick === undefined
        ? null
        : [{
          key: 'element',
          entries: [
            { id: 'show-link', run: 'show-link' as const, label: t`Show the details of the link`, icon: <Link2 className="size-4" /> },
            ...(linkMenu?.(menuLink) ?? []).map(({ onSelect, ...action }): MenuEntry => ({ ...action, run: onSelect })),
          ],
        }];
    }
    if (menuTarget?.kind === 'canvas') {
      const ofGraph: MenuSection = {
        key: 'graph',
        entries: [
          ...(draggable
            ? [{
              id: 'release-all',
              run: 'release-all' as const,
              label: releaseAllLabel(),
              caption: releaseAllCaption,
              icon: <WandSparkles className="size-4" />,
              shortcut: 'relayout' as const,
              disabledReason: focused !== null ? t`Leave the centred view first` : undefined,
            }]
            : []),
          { id: 'recentre', run: 'recentre' as const, label: t`Recentre the graph`, icon: <Scan className="size-4" />, shortcut: 'fit' as const },
          ...(focused === null ? [] : [{ id: 'focus-leave', run: 'focus-leave' as const, label: t`Leave the centred view`, icon: <X className="size-4" /> }]),
          ...(selection === undefined
            ? []
            : [{
              id: 'show-hidden',
              run: 'show-hidden' as const,
              label: hiddenCount === 0 ? t`Show the hidden nodes` : selection.labels.showHidden(hiddenCount),
              icon: <Eye className="size-4" />,
              shortcut: 'showHidden' as const,
              disabledReason: hiddenCount === 0 ? t`Nothing is hidden` : undefined,
            }]),
        ],
      };
      return canvasSelectionEntries.length === 0 ? [ofGraph] : [{ key: 'selection', entries: canvasSelectionEntries }, ofGraph];
    }
    return null;
  })();
  const runSelectionAction = (id: string): void => {
    const action = selectionActions.find((candidate) => candidate.id === id);
    if (action !== undefined && action.disabledReason === undefined) {
      actedOnRef.current = [...drawnPicked.nodeIds];
      action.onSelect();
      clearSelection();
    }
  };
  const runGeneric = (action: GenericAction): void => {
    if (action.startsWith('selection:')) {
      runSelectionAction(action.slice('selection:'.length));
    } else if (action === 'pin' && menuTarget?.kind === 'node') {
      togglePin(menuTarget.nodeId, menuTarget.pinned);
    } else if (action === 'copy-name') {
      copyName(nodeMenuShown?.name ?? '');
    } else if (action === 'expand-neighbours' && focused !== null && menuNodeNeighbours.length > 0) {
      startFocusByReader(focused.centreIds, focused.hops, new Set([...focused.extraIds, ...menuNodeNeighbours]));
    } else if (action === 'show-link' && menuLink !== undefined) {
      onLinkClick?.(menuLink);
    } else if (action === 'release-all') {
      releaseAll();
    } else if (action === 'toggle-picked' && menuNode !== undefined) {
      pick(toggleInSelection(drawnPicked, { kind: 'node', id: menuNode.id }));
    } else if (action === 'select-neighbours' && menuNode !== undefined) {
      selectNeighbours(menuNodeInPicked ? undefined : new Set([menuNode.id]));
    } else if (action === 'hide' && menuNode !== undefined) {
      hideNodes(menuNodeInPicked ? drawnPicked.nodeIds : new Set([menuNode.id]));
    } else if (action === 'select-all') {
      selectAll();
    } else if (action === 'invert') {
      invertSelection();
    } else if (action === 'clear-selection') {
      clearSelection();
    } else if (action === 'shortest-path') {
      toggleShortestPath();
    } else if (action === 'show-hidden') {
      showHidden();
    } else if (action === 'focus' && menuNode !== undefined) {
      startFocusByReader([menuNode.id]);
    } else if (action === 'focus-selection') {
      startFocusByReader(focusCandidates());
    } else if (action === 'focus-leave') {
      leaveFocusByReader();
    } else if (action === 'recentre') {
      const graph = graphRef.current;
      if (graph !== undefined) {
        fitWhole(graph, zoomMs);
      }
    }
  };
  const menuName = nodeMenuShown?.name ?? '';
  const menuLabel = menuTarget?.kind === 'node' ? t`Actions on ${menuName}` : menuTarget?.kind === 'link' ? t`Actions on the link` : t`Graph actions`;
  const menuPlacedLink = menuTarget?.kind === 'link' ? drawnData.links.find((placed) => placed.id === menuTarget.linkId) : undefined;
  const menuLinkFrom = menuPlacedLink === undefined ? null : endName(menuPlacedLink.source);
  const menuLinkTo = menuPlacedLink === undefined ? null : endName(menuPlacedLink.target);
  const menuTitle = menuTarget?.kind === 'node' ? menuName : (menuLinkFrom !== null && menuLinkTo !== null ? t`${menuLinkFrom} to ${menuLinkTo}` : t`Link`);
  const menuEntryOf = (entry: MenuEntry): ToolbarMenuEntry => ({
    id: entry.id,
    label: entry.label,
    icon: entry.icon,
    shortcut: entry.shortcut,
    disabledReason: entry.disabledReason,
    caption: entry.caption,
    entries: entry.entries,
    onSelect: () => (typeof entry.run === 'string' ? runGeneric(entry.run) : entry.run()),
  });

  const hasPicked = selectionSize(drawnPicked) > 0;
  const nothingSelected = t`Nothing is selected`;
  const selectMenu: Array<ToolbarMenuEntry> = [
    {
      id: 'neighbours',
      label: t`Select the neighbours`,
      icon: <Network className="size-4" />,
      shortcut: 'selectNeighbours',
      disabledReason: hasPicked ? undefined : nothingSelected,
      onSelect: () => selectNeighbours(),
    },
    {
      id: 'by-type',
      label: t`Select by type`,
      icon: <Group className="size-4" />,
      entries: types.map((type) => ({ id: type.id, label: type.label, count: type.count, onSelect: () => selectType(type.id) })),
    },
    ...(selection?.readings ?? []).map((reading, index): ToolbarMenuEntry => {
      const count = readingIds(reading).length;
      return {
        id: `reading-${reading.id}`,
        label: reading.label,
        count,
        separatorBefore: index === 0,
        disabledReason: count === 0 ? t`Nothing to select` : undefined,
        onSelect: () => selectReading(reading),
      };
    }),
    { id: 'invert', label: t`Invert the selection`, icon: <Repeat className="size-4" />, onSelect: invertSelection },
    { id: 'all', label: t`Select all`, icon: <SquareDashed className="size-4" />, shortcut: 'selectAll', onSelect: selectAll },
    {
      id: 'clear',
      label: t`Clear the selection`,
      icon: <SquareDashedX className="size-4" />,
      shortcut: 'escape',
      separatorBefore: true,
      disabledReason: hasPicked ? undefined : nothingSelected,
      onSelect: clearSelection,
    },
  ];
  const wheelNote = isFullScreen ? t`The wheel zooms the graph` : t`Ctrl or Cmd and the wheel zoom the graph`;
  const layeredToggle = toolbar?.layered;
  const arrangedAs: GraphArrangement = isLayered ? 'layers' : (inColumns ? 'columns' : 'forces');
  /** One step of the history whichever of the three it leaves, so an undo returns to the one before. */
  const applyArrangement = (from: GraphArrangement, target: GraphArrangement): void => {
    if ((from === 'layers') !== (target === 'layers')) {
      latestToolbar()?.layered?.onChange(target === 'layers');
    }
    setGraphInColumns(target === 'columns', instanceKey);
  };
  const arrangeAs = (target: GraphArrangement): void => {
    const before = arrangedAs;
    if (target === before) {
      return;
    }
    applyArrangement(before, target);
    history.record({
      label: arrangementLabel(target),
      undo: () => applyArrangement(target, before),
      redo: () => applyArrangement(before, target),
    });
  };
  const toolbarActions: Array<ToolbarAction> = [
    ...graphHistoryActions(history),
    { id: 'zoom-in', group: 'view', priority: 90, label: t`Zoom in`, note: wheelNote, shortcut: 'zoomIn', icon: <ZoomIn className="size-4" aria-hidden />, onSelect: () => stepZoom(ZOOM_STEP) },
    { id: 'zoom-out', group: 'view', priority: 89, label: t`Zoom out`, note: wheelNote, shortcut: 'zoomOut', icon: <ZoomOut className="size-4" aria-hidden />, onSelect: () => stepZoom(1 / ZOOM_STEP) },
    {
      id: 'fit',
      group: 'view',
      priority: 100,
      label: t`Fit the whole graph`,
      shortcut: 'fit',
      icon: <Scan className="size-4" aria-hidden />,
      onSelect: () => {
        const graph = graphRef.current;
        if (graph !== undefined) {
          fitWhole(graph, zoomMs);
        }
      },
    },
    ...(selection === undefined
      ? []
      : [{
        id: 'fit-selection',
        group: 'view' as const,
        priority: 70,
        label: t`Fit the selection`,
        shortcut: 'fitSelection' as const,
        icon: <Focus className="size-4" aria-hidden />,
        disabledReason: hasPicked ? undefined : nothingSelected,
        onSelect: frameSelection,
      }]),
    ...(markedNode !== undefined
      ? [{ id: 'locate-marked', group: 'view' as const, priority: 85, label: centreOnMarkedLabel ?? t`Centre on what this page is about`, icon: <LocateFixed className="size-4" aria-hidden />, onSelect: centreOnMarked }]
      : []),
    {
      id: 'full-screen',
      group: 'view',
      priority: 80,
      label: t`Full screen`,
      shortcut: 'fullScreen',
      pressed: isFullScreen,
      icon: isFullScreen ? <Minimize className="size-4" aria-hidden /> : <Maximize className="size-4" aria-hidden />,
      onSelect: onToggleFullScreen,
    },
    ...(hasLegend
      ? [{
        id: 'legend',
        group: 'view' as const,
        priority: 65,
        label: t`Legend`,
        shortcut: 'legend' as const,
        icon: <List className="size-4" aria-hidden />,
        pressed: legendVisible,
        disabledReason: legendFoldedByPanel ? t`No room for it beside the open panel` : undefined,
        onSelect: () => storeLegendVisible(!legendVisible),
      }]
      : []),
    ...(isFree || layeredToggle !== undefined
      ? [
        {
          id: 'forces',
          group: 'arrange' as const,
          priority: 62,
          label: t`Arrange by forces`,
          icon: <Orbit className="size-4" aria-hidden />,
          pressed: arrangedAs === 'forces',
          onSelect: () => arrangeAs('forces'),
        },
        {
          id: 'columns',
          group: 'arrange' as const,
          priority: 60,
          label: t`Arrange in columns`,
          icon: <Columns3 className="size-4" aria-hidden />,
          pressed: arrangedAs === 'columns',
          disabledReason: hasRings ? t`The rings around the centre place the nodes` : undefined,
          onSelect: () => arrangeAs('columns'),
        },
        ...(layeredToggle === undefined
          ? []
          : [{
            id: 'layered',
            group: 'arrange' as const,
            priority: 61,
            label: t`Arrange in layers`,
            note: t`The same drawing each time`,
            icon: <Workflow className="size-4" aria-hidden />,
            pressed: arrangedAs === 'layers',
            onSelect: () => arrangeAs('layers'),
          }]),
      ]
      : []),
    {
      id: 'focus',
      group: 'arrange',
      priority: 62,
      label: t`Focus on the selection`,
      shortcut: 'focus',
      icon: <Radar className="size-4" aria-hidden />,
      pressed: focused !== null,
      disabledReason: focused === null && focusCandidates().length === 0 ? t`Select a node first` : undefined,
      onSelect: toggleFocus,
    },
    ...(draggable
      ? [{
        id: 'release-all',
        group: 'arrange' as const,
        priority: 64,
        label: releaseAllLabel(),
        note: releaseAllCaption,
        caption: releaseAllCaption,
        shortcut: 'relayout' as const,
        icon: <WandSparkles className="size-4" aria-hidden />,
        disabledReason: focused !== null ? t`Leave the centred view first` : undefined,
        onSelect: releaseAll,
      }]
      : []),
    ...(selection === undefined
      ? []
      : [
        ...(drawnPicked.nodeIds.size !== 1
          ? []
          : [{
            id: 'focus-selection',
            group: 'selection' as const,
            priority: 105,
            label: t`Bring the selection to the centre`,
            icon: <Radar className="size-4" aria-hidden />,
            onSelect: () => startFocusByReader(focusCandidates()),
          }]),
        ...(hasPicked
          ? selectionActions.map((action): ToolbarAction => ({
            id: `selection:${action.id}`,
            group: action.toolbarGroup ?? 'selection',
            priority: 110,
            label: action.label,
            icon: action.icon,
            disabledReason: action.disabledReason,
            onSelect: () => runSelectionAction(action.id),
          }))
          : []),
        {
          id: 'box',
          group: 'selection' as const,
          priority: 75,
          label: t`Box selection`,
          icon: <SquareDashedMousePointer className="size-4" aria-hidden />,
          pressed: tool === 'box',
          onSelect: () => setTool(tool === 'box' ? null : 'box'),
        },
        {
          id: 'lasso',
          group: 'selection' as const,
          priority: 74,
          label: t`Lasso selection`,
          icon: <LassoSelect className="size-4" aria-hidden />,
          pressed: tool === 'lasso',
          onSelect: () => setTool(tool === 'lasso' ? null : 'lasso'),
        },
        { id: 'select', group: 'selection' as const, priority: 72, label: t`Select`, icon: <SquareDashed className="size-4" aria-hidden />, menu: selectMenu },
        {
          id: 'shortest-path',
          group: 'selection' as const,
          priority: 71,
          label: shortestPathLabel,
          shortcut: 'shortestPath' as const,
          icon: <Route className="size-4" aria-hidden />,
          pressed: highlightedPath !== null,
          disabledReason: shortestPathReason,
          onSelect: toggleShortestPath,
        },
        {
          id: 'select-links',
          group: 'selection' as const,
          priority: 69,
          label: t`Select the links of the selected nodes`,
          icon: <Spline className="size-4" aria-hidden />,
          disabledReason: needsNode,
          menu: selectLinksMenu,
        },
        {
          id: 'hide',
          group: 'selection' as const,
          priority: 73,
          label: t`Hide the selection`,
          shortcut: 'hide' as const,
          icon: <EyeOff className="size-4" aria-hidden />,
          disabledReason: drawnPicked.nodeIds.size > 0 ? undefined : t`Select a node first`,
          onSelect: hideSelection,
        },
        ...(hiddenCount === 0
          ? []
          : [{
            id: 'show-hidden',
            group: 'selection' as const,
            priority: 76,
            label: selection.labels.showHidden(hiddenCount),
            shortcut: 'showHidden' as const,
            icon: <Eye className="size-4" aria-hidden />,
            onSelect: showHidden,
          }]),
      ]),
    ...(linkDrawing === undefined
      ? []
      : [{
        id: 'draw-link',
        group: 'create' as const,
        priority: 78,
        label: linkDrawing.editLabel,
        icon: <Link2 className="size-4" aria-hidden />,
        pressed: editMode,
        onSelect: () => setEditMode((on) => !on),
      }]),
    ...(imageCaption === undefined
      ? []
      : [{ id: 'export-image', group: 'export' as const, priority: 40, label: t`Export as image`, icon: <ImageIcon className="size-4" aria-hidden />, onSelect: exportImage }]),
    { id: 'list', group: 'help', priority: 20, label: t`Move through the elements with the arrows`, icon: <ArrowDownUp className="size-4" aria-hidden />, onSelect: () => enterList(false) },
    { id: 'shortcuts', group: 'help', priority: 30, label: t`Keyboard shortcuts`, shortcut: 'help', icon: <Keyboard className="size-4" aria-hidden />, onSelect: openShortcuts },
    ...(toolbar?.actions ?? []),
  ];
  const pickedLinkCount = drawnPicked.linkIds.size;
  const selectedText = ((): string => {
    if (selection === undefined) {
      return '';
    }
    if (pickedLinkCount === 0) {
      return selection.labels.selected(pickedCount, shownNodeCount);
    }
    const linksText = selection.labels.links(pickedLinkCount);
    if (pickedCount === 0) {
      return t`${linksText} selected`;
    }
    const nodesText = selection.labels.nodes(pickedCount);
    return t`${nodesText} and ${linksText} selected`;
  })();
  const toolbarLeading = selection === undefined && !drawsLinksByHand
    ? null
    : (
      <>
        {selection !== undefined && (hasPicked
          ? (
            <ToolHint label={t`Fit the selection`} shortcut="fitSelection">
              <Button priority="tertiary" size="md" className="tabular-nums" onClick={frameSelection}>{selectedText}</Button>
            </ToolHint>
          )
          : (
            <>
              <ToolHint label={t`Select all`} shortcut="selectAll">
                <Button priority="tertiary" size="md" className="tabular-nums" onClick={selectAll}>{selection.labels.nodes(shownNodeCount)}</Button>
              </ToolHint>
              <ToolHint label={t`Select all the links`}>
                <Button priority="tertiary" size="md" className="tabular-nums" onClick={selectAllLinks}>{selection.labels.links(shownLinkCount)}</Button>
              </ToolHint>
            </>
          ))}
        {drawsLinksByHand && <span className="whitespace-nowrap px-1 text-content-caption text-default-secondary">{linkDrawing.editHint}</span>}
      </>
    );

  const centreNames = focused === null
    ? []
    : focused.centreIds.map((id) => {
      const centre = drawnData.nodes.find((node) => node.id === id);
      return centre === undefined ? id : nameOf(centre);
    });
  const centreText = focusChipText(centreNames);
  const givenHopsOptions = focusHops?.options;
  const hopsOptions = typeof givenHopsOptions === 'function'
    ? givenHopsOptions(focused?.centreIds ?? [])
    : (givenHopsOptions ?? defaultFocusHopsOptions());
  const focusChip = focused === null
    ? null
    : (form: FocusForm): ReactNode => (
      <>
        <TooltipHint hint={t`Centred on ${centreText}`}>
          <Chip
            label={centreText}
            startIcon={<Radar className="size-3.5" aria-hidden />}
            onDelete={leaveFocusByReader}
            deleteLabel={t`Leave the centred view`}
          />
        </TooltipHint>
        {form !== 'overflow' && (
          <ColumnGraphFocusHops
            options={hopsOptions}
            value={focused.hops}
            beyond={focused.beyond}
            compact={form === 'compact'}
            onChange={changeHops}
          />
        )}
      </>
    );
  const title = focusHopsTitle();
  const hopsCurrent = focused === null ? undefined : (hopsOptions.find((option) => option.value === focused.hops) ?? hopsOptions[0]);
  const currentLabel = hopsCurrent?.label ?? '';
  const focusHopsAction: ToolbarAction | null = focused === null
    ? null
    : {
      id: 'focus-hops',
      group: 'arrange',
      priority: 0,
      label: t`${title}: ${currentLabel}`,
      caption: focusHopsNote(focused.hops, focused.beyond) ?? undefined,
      icon: <Waypoints className="size-4" aria-hidden />,
      menu: hopsOptions.map((option) => ({
        id: `focus-hops:${String(option.value)}`,
        label: option.label,
        checked: option.value === focused.hops,
        onSelect: () => changeHops(option.value),
      })),
    };

  const fadedCount = fadedIds === undefined ? 0 : nodes.filter((node) => fadedIds.has(node.id)).length;
  const noticeKind: ColumnGraphNoticeKind | null = failure === undefined
    ? (refreshing === true
      ? null
      : emptyKindOf({
        givenCount: givenNodes.length,
        drawnCount: nodes.length,
        fadedCount,
        activeFilters: toolbar?.filters === undefined ? 0 : activeFilterCount(toolbar.filters.sections, toolbar.filters.alsoActive),
      }))
    : 'error';

  return (
    <>
      <ul
        ref={listRef}
        className="sr-only"
        aria-label={accessibleLabel}
        onKeyDown={onListKeyDown}
        onContextMenu={openMenuOnItemContextMenu}
        onFocus={onListFocus}
        onBlur={onListBlur}
      >
        {accessibleItems}
      </ul>
      <div
        ref={containerRef}
        className={`relative w-full ${height === undefined ? 'min-h-0 flex-1' : ''}`}
        style={height === undefined ? undefined : { height: height - GRAPH_TOOLBAR_HEIGHT }}
        onClick={selectAt}
        onContextMenu={openMenuOnCanvas}
        onDoubleClick={expandAt}
        onPointerMove={pointAt}
        onPointerEnter={() => {
          pointerInsideRef.current = true;
        }}
        onPointerLeave={() => {
          pointerInsideRef.current = false;
          setPointedNodeId(null);
          setPointedLinkId(null);
          setLoopHint(null);
          leaveCard();
        }}
        onKeyDownCapture={() => {
          framingStoppedRef.current = true;
        }}
        // Captured, because d3-zoom stops the propagation of the press that starts a pan: the
        // framing loop would otherwise pull the view back under the reader's hand every frame.
        onPointerDownCapture={(event) => {
          if (event.target instanceof Element && event.target.closest('[data-column-graph-card], [data-column-graph-legend], [data-column-graph-notice]') !== null) {
            return;
          }
          framingStoppedRef.current = true;
          pressingRef.current = true;
          closeCard();
          if (event.button === 2) {
            rightPressRef.current = event.target instanceof HTMLCanvasElement ? { x: event.clientX, y: event.clientY, dragged: false } : null;
            return;
          }
          if (event.button !== 0) {
            return;
          }
          zoomedByHandRef.current = true;
          restoredViewRef.current = undefined;
          draggedRef.current = false;
          pressRef.current = canDrag && hitAt(event)?.kind === 'node' ? null : { x: event.clientX, y: event.clientY };
          const grabbed = reachableHit(event.clientX, event.clientY);
          if (tool === null) {
            gripRef.current = grabbed === null ? 'pan' : (canDrag && !drawsLinksByHand && grabbed.kind === 'node' ? 'drag' : null);
            refreshCursor(event.clientX, event.clientY);
          }
        }}
      >
        {size.width > 0 && size.height > 0 && !awaitingArrangement && (
          <div
            className="transition-opacity motion-reduce:transition-none"
            style={{ opacity: isRevealed ? 1 : 0 }}
          >
            <ForceGraph2D
            // A callback ref, not the ref object: react-kapsule's imperative handle never reaches an
            // object ref here, so every call through `graphRef.current?.` would be a silent no-op. The
            // cast is what lets one through, since the library types this prop as an object ref alone.
            // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- see above: a callback ref is what works, and the prop's declared type admits only an object ref
              ref={attachGraph as unknown as RefObject<GraphHandle<N, L> | undefined>}
              graphData={drawnData}
              width={size.width}
              height={size.height}
              backgroundColor="transparent"
              warmupTicks={isFree ? (isRevealed ? 0 : FREE_WARMUP_TICKS) : isLayered ? 0 : WARMUP_TICKS}
              cooldownTicks={isFree ? FREE_COOLDOWN_TICKS : isLayered ? LAYERED_COOLDOWN_TICKS : COOLDOWN_TICKS}
              d3AlphaMin={isFree ? FREE_ALPHA_MIN : 0}
              d3AlphaDecay={ALPHA_DECAY}
              d3VelocityDecay={VELOCITY_DECAY}
              nodeRelSize={NODE_RADIUS}
              nodeCanvasObject={paintPlacedNode}
              linkCanvasObject={paintPlacedLink}
              onRenderFramePre={paintBelow}
              onRenderFramePost={paintAbove}
              enableNodeDrag={canDrag && !drawsLinksByHand}
              nodePointerAreaPaint={(node, color, ctx, globalScale) => {
                ctx.beginPath();
                ctx.arc(node.x ?? 0, node.y ?? 0, hitReach(nodeReach(node), minNodeHitPx?.(node) ?? 0, globalScale), 0, Math.PI * 2);
                ctx.fillStyle = color;
                ctx.fill();
              }}
              onNodeDrag={(node, step) => {
                if (dragStartRef.current === null) {
                  dragStartRef.current = placementNow();
                }
                if (glideRef.current.pinned.size > 0) {
                  stopGlide();
                }
                finishFocusMove();
                draggedRef.current = true;
                closeCard();
                if (drawnPicked.nodeIds.has(node.id)) {
                  moveAlong(drawnData.nodes, drawnPicked.nodeIds, node.id, step);
                }
              }}
              onNodeDragEnd={(node) => {
                const dragStart = dragStartRef.current;
                dragStartRef.current = null;
                if (dragStart !== null) {
                  const names = namesOf(new Set([node.id, ...drawnPicked.nodeIds]));
                  recordPlacement(t`move ${names}`, dragStart);
                }
                // force-graph lets go of a dragged node; the reader put it there, so it stays.
                node.fx = node.x;
                node.fy = node.y;
                const moved = drawnPicked.nodeIds.has(node.id) ? drawnPicked.nodeIds : new Set<string>();
                pinWhereTheyStand(drawnData.nodes, moved);
                if (focusMemoryRef.current !== null) {
                  return;
                }
                heldIdsRef.current = new Set([...heldIdsRef.current, node.id, ...moved]);
                saveArrangement();
              }}
              minZoom={lowestZoom}
              onZoomEnd={keepView}
              maxZoom={MAX_ZOOM}
              enableZoomInteraction={false}
              nodeLabel={NO_LABEL}
            />
          </div>
        )}
        {linkDraft !== null && (
          <svg aria-hidden className="pointer-events-none absolute inset-0 size-full">
            <line
              x1={linkDraft.from.x}
              y1={linkDraft.from.y}
              x2={(linkDraft.target ?? linkDraft.pointer).x}
              y2={(linkDraft.target ?? linkDraft.pointer).y}
              className="stroke-[var(--fds-color-filigran-brand-primary)]"
              strokeWidth={2}
              strokeDasharray="6 4"
              strokeLinecap="round"
            />
            {linkDraft.target !== null && (
              <circle
                cx={linkDraft.target.x}
                cy={linkDraft.target.y}
                r={linkDraft.target.radius + DRAFT_RING_GAP_PX}
                className="fill-none stroke-[var(--fds-color-filigran-brand-primary)]"
                strokeWidth={2}
              />
            )}
          </svg>
        )}
        {selection !== undefined && tool !== null && (
          <SelectionGesture tool={tool} clickTolerance={PAN_THRESHOLD_PX} onShape={selectInShape} onClick={selectAtPoint} />
        )}
        {cardContent !== null && cardPlacement !== null && (
          <Paper
            ref={cardRef}
            elevation={3}
            padding={16}
            role="group"
            aria-label={t`Details on hover`}
            data-column-graph-card=""
            className="absolute z-[30] overflow-y-auto shadow-md motion-safe:animate-in motion-safe:fade-in"
            style={{ left: cardPlacement.left, top: cardPlacement.top, width: CARD_WIDTH, maxHeight: size.height }}
            onPointerEnter={keepCard}
            onPointerLeave={leaveCard}
            onPointerMove={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex flex-col gap-2">
              <Text variant="content-compact" as="div">{cardContent}</Text>
              {cardHasMenu && <Text variant="content-caption" as="div" className="text-default-secondary">{t`Right-click for its actions`}</Text>}
            </div>
          </Paper>
        )}
        {legendVisible && legendContent !== undefined && (
          <ColumnGraphLegend
            content={legendContent}
            folded={foldedLegendSections}
            onToggleSection={toggleLegendSection}
            onSelectNodes={selection === undefined ? undefined : selectCarriers}
          />
        )}
        {noticeKind !== null && (
          <ColumnGraphNotice
            key={noticeKind}
            kind={noticeKind}
            emptyContent={emptyState}
            failure={failure}
            onClearFilters={toolbar?.filters?.onClear}
            onShowHidden={showHidden}
          />
        )}
        {loopHint !== null && hintLink !== undefined && (
          <div
            role="tooltip"
            className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-md border border-elevation-subtle-soft bg-[var(--fds-bg-elevation-default-layer-1)] px-2 py-1 shadow-md"
            style={{
              left: Math.min(Math.max(loopHint.x, LOOP_HINT_MAX_WIDTH / 2), Math.max(LOOP_HINT_MAX_WIDTH / 2, size.width - LOOP_HINT_MAX_WIDTH / 2)),
              top: loopHint.y + LOOP_HINT_OFFSET,
              width: 'max-content',
              maxWidth: LOOP_HINT_MAX_WIDTH,
            }}
          >
            <Text variant="content-caption" as="div">{loopHintText}</Text>
          </div>
        )}
        <Menu
          open={menuSections !== null}
          modal={false}
          onOpenChange={(open) => {
            if (!open) {
              setOpenMenu(null);
            }
          }}
        >
          {/* Mounted while closed too, so the menu sees the key that opens it and moves the focus onto its first entry. */}
          <MenuTrigger asChild>
            <span
              aria-hidden
              // The menu is named by its trigger, through `aria-labelledby`, which outranks its own `aria-label`.
              aria-label={menuLabel}
              tabIndex={-1}
              className="pointer-events-none absolute size-px"
              style={{ left: openMenu?.x ?? 0, top: openMenu?.y ?? 0 }}
            />
          </MenuTrigger>
          {menuSections !== null && openMenu !== null && (
            <MenuContent
              key={`${openMenu.x}:${openMenu.y}`}
              side="bottom"
              collisionPadding={8}
              className="max-w-[min(320px,calc(100vw-16px))]"
              onContextMenu={(event) => event.preventDefault()}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                openMenu.returnFocus?.focus();
              }}
            >
              {menuSections.map((section, index) => (
                <Fragment key={section.key}>
                  {index > 0 && <MenuSeparator />}
                  <MenuLabel>
                    {section.key === 'element'
                      ? (
                        <TooltipHintProvider>
                          <TooltipHint hint={menuTitle}>
                            <span className="min-w-0 truncate">{menuTitle}</span>
                          </TooltipHint>
                        </TooltipHintProvider>
                      )
                      : (section.key === 'selection' ? t`Selection` : t`Graph`)}
                  </MenuLabel>
                  <MenuEntries entries={section.entries.map(menuEntryOf)} />
                </Fragment>
              ))}
            </MenuContent>
          )}
        </Menu>
      </div>
      <ColumnGraphToolbar
        rootRef={toolbarRef}
        actions={toolbarActions}
        leading={toolbarLeading}
        focusChip={focusChip}
        focusHopsAction={focusHopsAction}
        counters={toolbar?.counters}
        filters={toolbar?.filters}
        refreshing={refreshing}
        searchSlot={(collapsed, onEngagedChange) => (
          <ColumnGraphSearch
            ref={searchRef}
            collapsed={collapsed}
            onEngagedChange={onEngagedChange}
            candidates={searchCandidates}
            onSelect={searchSelect}
            onLocate={searchLocate}
            onClear={searchClear}
            holdsSelection={searchHoldsSelection}
          />
        )}
        onPointerEnter={() => {
          pointerInsideRef.current = true;
          leaveCard();
        }}
        onPointerLeave={() => {
          pointerInsideRef.current = false;
        }}
      />
      <ShortcutsDialog
        open={shortcutsOpen}
        onOpenChange={(open) => {
          if (open) {
            openShortcuts();
          } else {
            closeShortcuts();
          }
        }}
        available={availableShortcuts}
        isFullScreen={isFullScreen}
        onReturnFocus={returnFocusFromShortcuts}
      />
    </>
  );
};
