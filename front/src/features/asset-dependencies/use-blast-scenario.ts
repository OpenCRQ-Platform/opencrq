import { useState } from 'react';
import type { DependencyGraphView } from './graph-view-options';
import { viewAfterLeaving } from './blast-scenario-utils';

interface BlastScenarioInput {
  /** The view on screen. */
  layout: DependencyGraphView,
  persistLayout: (view: DependencyGraphView) => void,
  /** What the address holds as failing. */
  failing: ReadonlyArray<string>,
  setFailing: (ids: Array<string>) => void,
}

interface BlastScenario {
  /** The view the blast radius was reached from, while it is on screen and one is known. */
  previousView: Exclude<DependencyGraphView, 'blast'> | null,
  /** Opens the blast radius of these assets on the page, remembering the view it leaves. */
  show: (ids: Array<string>) => void,
  /** Ends the scenario: the address forgets the failing assets and the view it was reached from comes back. */
  leave: () => void,
  /** The toolbar's choice of view. */
  switchView: (next: DependencyGraphView) => void,
}

/** The blast radius as a view a graph enters from another and leaves for it, whatever way in. */
export const useBlastScenario = ({ layout, persistLayout, failing, setFailing }: BlastScenarioInput): BlastScenario => {
  const [previous, setPrevious] = useState<DependencyGraphView | null>(null);
  const remember = (): void => {
    if (layout !== 'blast') {
      setPrevious(layout);
    }
  };
  return {
    previousView: layout === 'blast' && previous !== null ? viewAfterLeaving(previous) : null,
    show: (ids) => {
      remember();
      persistLayout('blast');
      setFailing(ids);
    },
    leave: () => {
      persistLayout(viewAfterLeaving(previous));
      setFailing([]);
      setPrevious(null);
    },
    switchView: (next) => {
      if (next === 'blast') {
        remember();
      }
      persistLayout(next);
      if (next !== 'blast' && failing.length > 0) {
        setFailing([]);
      }
    },
  };
};
