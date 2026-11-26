import { useState } from 'react';
import type { FocusHops } from '../../components/shared/column-graph-focus-hops-utils';
import type { DependencyGraphView } from './graph-view-options';
import { viewAfterLeaving } from './blast-scenario-utils';

interface BlastScenarioInput {
  /** The view the page remembers from one visit to the next: never the blast radius, which only an address or a click opens. */
  remembered: DependencyGraphView,
  rememberView: (view: DependencyGraphView) => void,
  /** What the address holds as failing. */
  failing: ReadonlyArray<string>,
  /** `reach` is the links from a failing asset the blast radius counts: left out, the address keeps what it holds. */
  setFailing: (ids: Array<string>, reach?: FocusHops) => void,
}

interface BlastScenario {
  /** The view on screen: the blast radius while the address names failing assets or the reader opened it, else the remembered view. */
  layout: DependencyGraphView,
  /** The view the blast radius was reached from, while it is on screen and one is known. */
  previousView: Exclude<DependencyGraphView, 'blast'> | null,
  /** Opens the blast radius of these assets on the page, remembering the view it leaves. */
  show: (ids: Array<string>, reach?: FocusHops) => void,
  /** Ends the scenario: the address forgets the failing assets and the view it was reached from comes back. */
  leave: () => void,
  /** The toolbar's choice of view. */
  switchView: (next: DependencyGraphView) => void,
}

/** The blast radius as a view a graph enters from another and leaves for it, whatever way in. */
export const useBlastScenario = ({ remembered, rememberView, failing, setFailing }: BlastScenarioInput): BlastScenario => {
  const [previous, setPrevious] = useState<DependencyGraphView | null>(null);
  const [isOpened, setIsOpened] = useState(false);
  const layout: DependencyGraphView = failing.length > 0 || isOpened ? 'blast' : viewAfterLeaving(remembered);
  const remember = (): void => {
    if (layout !== 'blast') {
      setPrevious(layout);
    }
  };
  return {
    layout,
    previousView: layout === 'blast' && previous !== null ? viewAfterLeaving(previous) : null,
    show: (ids, reach) => {
      remember();
      setFailing(ids, reach);
    },
    leave: () => {
      setIsOpened(false);
      setFailing([], 'all');
      setPrevious(null);
    },
    switchView: (next) => {
      if (next === 'blast') {
        remember();
        setIsOpened(true);
        return;
      }
      setIsOpened(false);
      rememberView(next);
      if (failing.length > 0) {
        setFailing([], 'all');
      }
    },
  };
};
