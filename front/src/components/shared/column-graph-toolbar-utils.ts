/** Left to right, each group set apart from the next by a divider. */
export const TOOLBAR_GROUPS = ['history', 'view', 'views', 'arrange', 'selection', 'edit', 'export', 'help'] as const;
export type ToolbarGroupId = typeof TOOLBAR_GROUPS[number];

/** The panels a card lays over the canvas write this height in their own classes, so they stand clear of the toolbar. */
export const GRAPH_TOOLBAR_HEIGHT = 48;

export interface ToolbarCandidate {
  id: string,
  /** Actions of a group sit together, after a divider. */
  group: string,
  /** Higher stays in the toolbar longer. Zero or less always goes to "More actions". */
  priority: number,
  /**
   * Paid for before anything else and kept out of "More actions" while the pinned actions fit the room
   * together. When they do not, they all go to "More actions", as the group they form.
   */
  pinned?: boolean,
}

export interface ToolbarMetrics {
  /** Room taken by one icon button and the gap after it. */
  action: number,
  /** Room taken by the divider opening a group. */
  divider: number,
  /** Room taken by the "More actions" button, which exists once an action does not fit. */
  more: number,
}

/** A medium icon button (36 px) and the toolbar gap after it. */
const TOOLBAR_ACTION_WIDTH = 40;
/** A vertical divider with its margins and the toolbar gap after it. */
const TOOLBAR_DIVIDER_WIDTH = 17;

const TOOLBAR_METRICS: ToolbarMetrics = {
  action: TOOLBAR_ACTION_WIDTH,
  divider: TOOLBAR_DIVIDER_WIDTH,
  more: TOOLBAR_ACTION_WIDTH,
};

/** The search field (220 px) and the toolbar gap after it. */
export const TOOLBAR_SEARCH_FIELD_WIDTH = 224;

interface ToolbarPlan {
  shown: ReadonlySet<string>,
  /** What the shown actions, their dividers and the "More actions" button take; zero for an unmeasured room. */
  used: number,
  /** In the order the candidates were given: what "More actions" lists. */
  overflowed: ReadonlyArray<string>,
}

/** What the pinned actions take together, their dividers included. */
const pinnedWidth = (candidates: ReadonlyArray<ToolbarCandidate>, metrics: ToolbarMetrics): number => {
  const openGroups = new Set<string>();
  let width = 0;
  for (const candidate of candidates.filter((other) => other.pinned === true)) {
    width += metrics.action + (openGroups.has(candidate.group) ? 0 : metrics.divider);
    openGroups.add(candidate.group);
  }
  return width;
};

const fitWithin = (candidates: ReadonlyArray<ToolbarCandidate>, room: number, metrics: ToolbarMetrics): { shown: Set<string>, used: number } => {
  const shown = new Set<string>();
  const openGroups = new Set<string>();
  let used = 0;
  const holdsPinned = pinnedWidth(candidates, metrics) <= room;
  candidates
    .map((candidate, index) => ({ candidate, index }))
    .filter(({ candidate }) => candidate.pinned === true ? holdsPinned : candidate.priority > 0)
    .sort((a, b) => Number(b.candidate.pinned === true) - Number(a.candidate.pinned === true)
      || b.candidate.priority - a.candidate.priority
      || a.index - b.index)
    .forEach(({ candidate }) => {
      const cost = metrics.action + (openGroups.has(candidate.group) ? 0 : metrics.divider);
      if (candidate.pinned !== true && used + cost > room) {
        return;
      }
      used += cost;
      shown.add(candidate.id);
      openGroups.add(candidate.group);
    });
  return { shown, used };
};

/**
 * Which actions stay in the toolbar within `room`, the pinned ones first then the most important,
 * each costing a button and, for the first of its group, a divider. What an action is doing, a toggle
 * being on say, never changes the plan: the same width and the same actions give the same toolbar.
 * Whatever is left out, and every action of priority zero, goes to "More actions", whose own button
 * is paid for as soon as it exists. An unmeasured toolbar (`room` not finite) keeps every action that is not rare.
 */
export const planToolbarOverflow = (
  candidates: ReadonlyArray<ToolbarCandidate>,
  room: number,
  metrics: ToolbarMetrics = TOOLBAR_METRICS,
): ToolbarPlan => {
  const split = (shown: ReadonlySet<string>, used: number): ToolbarPlan => ({
    shown,
    used,
    overflowed: candidates.filter((candidate) => !shown.has(candidate.id)).map((candidate) => candidate.id),
  });
  if (!Number.isFinite(room)) {
    return split(new Set(candidates.filter((candidate) => candidate.priority > 0 || candidate.pinned === true).map((candidate) => candidate.id)), 0);
  }
  const everything = fitWithin(candidates, room, metrics);
  const plan = split(everything.shown, everything.used);
  if (plan.overflowed.length === 0) {
    return plan;
  }
  const reduced = fitWithin(candidates, room - metrics.more, metrics);
  return split(reduced.shown, reduced.used + metrics.more);
};

/**
 * Whether the search is a field or an icon button that opens it. The field outranks every action that
 * can leave the toolbar: only the pinned ones, which never leave it, are paid for before it, so it gives
 * way to an icon only where the pinned actions and the field together do not fit.
 */
export const planToolbarSearch = (
  candidates: ReadonlyArray<ToolbarCandidate>,
  room: number,
  metrics: ToolbarMetrics = TOOLBAR_METRICS,
): 'field' | 'icon' => {
  if (!Number.isFinite(room)) {
    return 'field';
  }
  const pinned = pinnedWidth(candidates, metrics);
  return (pinned <= room ? pinned : 0) + TOOLBAR_SEARCH_FIELD_WIDTH <= room ? 'field' : 'icon';
};

/**
 * The form of the chip of a focus: its names while the toolbar still holds every action it would
 * hold with the count, the count of its centres as soon as the names would cost one or overflow it.
 * The widths are what the names take beyond the count, and what the count takes.
 */
export const planFocusChip = (
  candidates: ReadonlyArray<ToolbarCandidate>,
  room: number,
  fullWidth: number,
  compactWidth: number,
  metrics: ToolbarMetrics = TOOLBAR_METRICS,
): 'full' | 'compact' => {
  if (!Number.isFinite(room) || fullWidth <= compactWidth) {
    return 'full';
  }
  const withNames = planToolbarOverflow(candidates, room - fullWidth, metrics);
  const withCount = planToolbarOverflow(candidates, room - compactWidth, metrics);
  return withNames.shown.size === withCount.shown.size && withNames.used + fullWidth <= room ? 'full' : 'compact';
};

export type FocusForm = 'full' | 'compact' | 'overflow';

/**
 * The form of a focus's controls: names and note as text, the centres counted with the note in the
 * depth's tooltip, or the depth left to "More actions". `room` is what the chip alone leaves,
 * `fullExtra` what names and note take beyond the compact form, `hopsExtra` the depth's button.
 */
export const planFocusForm = (
  candidates: ReadonlyArray<ToolbarCandidate>,
  room: number,
  fullExtra: number,
  hopsExtra: number,
  metrics: ToolbarMetrics = TOOLBAR_METRICS,
): FocusForm => {
  if (!Number.isFinite(room)) {
    return 'full';
  }
  if (planToolbarOverflow(candidates, room - hopsExtra, metrics).used + hopsExtra > room) {
    return 'overflow';
  }
  return planFocusChip(candidates, room - hopsExtra, fullExtra, 0, metrics);
};
