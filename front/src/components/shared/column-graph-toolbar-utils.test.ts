import { describe, expect, it } from 'vitest';
import type { ToolbarCandidate, ToolbarMetrics } from './column-graph-toolbar-utils';
import { planToolbarOverflow, planToolbarSearch, TOOLBAR_SEARCH_FIELD_WIDTH } from './column-graph-toolbar-utils';

const METRICS: ToolbarMetrics = { action: 40, divider: 20, more: 40 };

const candidate = (id: string, group: string, priority: number, pinned?: boolean): ToolbarCandidate => ({ id, group, priority, pinned });

const CANDIDATES = [
  candidate('zoom-in', 'view', 90),
  candidate('zoom-out', 'view', 80),
  candidate('box', 'selection', 70),
  candidate('export', 'export', 20),
];

describe('planToolbarOverflow', () => {
  it('keeps every action when the room holds them with their dividers', () => {
    // 4 buttons and 3 dividers
    const plan = planToolbarOverflow(CANDIDATES, 4 * 40 + 3 * 20, METRICS);
    expect([...plan.shown]).toEqual(expect.arrayContaining(['zoom-in', 'zoom-out', 'box', 'export']));
    expect(plan.overflowed).toEqual([]);
  });

  it('charges a divider once per group, not per action', () => {
    const plan = planToolbarOverflow(CANDIDATES.slice(0, 2), 2 * 40 + 20, METRICS);
    expect(plan.overflowed).toEqual([]);
  });

  it('moves the least important actions to More actions, which pays for its own button', () => {
    // One unit short of everything: the button of "More actions" takes room from the last action.
    const plan = planToolbarOverflow(CANDIDATES, 4 * 40 + 3 * 20 - 1, METRICS);
    expect([...plan.shown].sort()).toEqual(['box', 'zoom-in', 'zoom-out']);
    expect(plan.overflowed).toEqual(['export']);
  });

  it('reports what the plan spends, the button of "More actions" included when it exists', () => {
    expect(planToolbarOverflow(CANDIDATES, 4 * 40 + 3 * 20, METRICS).used).toBe(4 * 40 + 3 * 20);
    expect(planToolbarOverflow(CANDIDATES, 4 * 40 + 3 * 20 - 1, METRICS).used).toBe(3 * 40 + 2 * 20 + 40);
    expect(planToolbarOverflow(CANDIDATES, Number.POSITIVE_INFINITY, METRICS).used).toBe(0);
  });

  it.each([0, 41, 77, 100, 139, 180, 219, 220, 400])('never spends more than the %i it is given, "More actions" included', (room) => {
    const plan = planToolbarOverflow(CANDIDATES, room, METRICS);
    const groups = new Set(CANDIDATES.filter((entry) => plan.shown.has(entry.id)).map((entry) => entry.group));
    const spent = plan.shown.size * 40 + groups.size * 20 + (plan.overflowed.length > 0 ? 40 : 0);
    expect(spent).toBeLessThanOrEqual(Math.max(room, 40));
  });

  it('keeps the same actions whichever toggles are on', () => {
    const toggles = (on: boolean): Array<ToolbarCandidate & { pressed: boolean }> => [
      { ...candidate('zoom-in', 'view', 90), pressed: false },
      { ...candidate('lasso', 'selection', 10), pressed: on },
      { ...candidate('columns', 'arrange', 60), pressed: on },
    ];
    const room = 2 * 40 + 2 * 20 + 40;
    expect(planToolbarOverflow(toggles(true), room, METRICS)).toEqual(planToolbarOverflow(toggles(false), room, METRICS));
  });

  it('keeps a pinned action before more important ones', () => {
    const candidates = [candidate('zoom-in', 'view', 90), candidate('mode', 'views', 95, true)];
    expect([...planToolbarOverflow(candidates, 40 + 20 + 40, METRICS).shown]).toEqual(['mode']);
  });

  it('sends the pinned actions to More actions together once they do not all fit', () => {
    const views = [candidate('view-a', 'views', 95, true), candidate('view-b', 'views', 95, true), candidate('view-c', 'views', 95, true)];
    const candidates = [...views, candidate('zoom-in', 'view', 90)];
    // 3 buttons and 1 divider hold the views, with 40 for "More actions"
    const holds = 3 * 40 + 20 + 40;

    expect([...planToolbarOverflow(candidates, holds, METRICS).shown].sort()).toEqual(['view-a', 'view-b', 'view-c']);
    const plan = planToolbarOverflow(candidates, holds - 1, METRICS);
    expect([...plan.shown]).toEqual(['zoom-in']);
    expect(plan.overflowed).toEqual(['view-a', 'view-b', 'view-c']);
  });

  it('keeps a pinned action of priority zero', () => {
    const plan = planToolbarOverflow([candidate('mode', 'views', 0, true)], 100, METRICS);
    expect([...plan.shown]).toEqual(['mode']);
  });

  it('sends an action of priority zero to More actions however much room there is', () => {
    const plan = planToolbarOverflow([candidate('zoom-in', 'view', 90), candidate('rare', 'view', 0)], 10_000, METRICS);
    expect([...plan.shown]).toEqual(['zoom-in']);
    expect(plan.overflowed).toEqual(['rare']);
  });

  it('keeps the order of the candidates in what overflows', () => {
    const plan = planToolbarOverflow([
      candidate('a', 'view', 10),
      candidate('b', 'view', 50),
      candidate('c', 'view', 30),
    ], 40 + 20 + 40, METRICS);
    expect([...plan.shown]).toEqual(['b']);
    expect(plan.overflowed).toEqual(['a', 'c']);
  });

  it('breaks a tie of priority in favour of the first action given', () => {
    const plan = planToolbarOverflow([candidate('first', 'view', 50), candidate('second', 'view', 50), candidate('third', 'view', 50)], 3 * 40 + 20 - 1, METRICS);
    expect([...plan.shown]).toEqual(['first']);
  });

  it('puts everything in More actions when not even one button fits', () => {
    const plan = planToolbarOverflow(CANDIDATES, 30, METRICS);
    expect(plan.shown.size).toBe(0);
    expect(plan.overflowed).toEqual(['zoom-in', 'zoom-out', 'box', 'export']);
  });

  it('can fit a cheaper action of a group already open after one that did not fit', () => {
    const plan = planToolbarOverflow([
      candidate('a', 'view', 90),
      candidate('b', 'selection', 80),
      candidate('c', 'view', 70),
    ], 2 * 40 + 20 + 40, METRICS);
    expect([...plan.shown].sort()).toEqual(['a', 'c']);
    expect(plan.overflowed).toEqual(['b']);
  });

  it('keeps every action that is not rare while the toolbar is not measured', () => {
    const plan = planToolbarOverflow([...CANDIDATES, candidate('rare', 'help', 0)], Number.POSITIVE_INFINITY, METRICS);
    expect(plan.shown.size).toBe(4);
    expect(plan.overflowed).toEqual(['rare']);
  });
});

describe('planToolbarSearch', () => {
  const withViews = [candidate('view:a', 'views', 95, true), candidate('view:b', 'views', 95, true), ...CANDIDATES];
  const viewsWidth = 2 * 40 + 20;

  it('is a field while the toolbar is not measured', () => {
    expect(planToolbarSearch(CANDIDATES, Number.POSITIVE_INFINITY, METRICS)).toBe('field');
  });

  it('is a field over every action that can leave the toolbar', () => {
    expect(planToolbarSearch(withViews, viewsWidth + TOOLBAR_SEARCH_FIELD_WIDTH, METRICS)).toBe('field');
    expect(planToolbarSearch(CANDIDATES, TOOLBAR_SEARCH_FIELD_WIDTH, METRICS)).toBe('field');
  });

  it('is an icon where the pinned actions and the field do not fit together', () => {
    expect(planToolbarSearch(withViews, viewsWidth + TOOLBAR_SEARCH_FIELD_WIDTH - 1, METRICS)).toBe('icon');
  });
});

describe('a companion', () => {
  it('is paid for with its action, so both stay or both leave', () => {
    const candidates = [{ ...candidate('focus', 'arrange', 62), companionWidth: 70 }, candidate('other', 'arrange', 60)];
    // one divider, the focus button with its companion, then the other button
    const room = 20 + 40 + 70 + 40;

    expect(planToolbarOverflow(candidates, room, METRICS).overflowed).toEqual([]);
    expect(planToolbarOverflow(candidates, room - 1, METRICS).shown.has('focus')).toBe(false);
  });
});
