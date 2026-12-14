/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { markRowsPageChange } from './rows-page-change';
import { ScrollAwayHeaderLayout } from './scroll-away-header-layout';

let now = 0;
let resized: Array<{ target: Element, notify: () => void }> = [];

beforeEach(() => {
  now = 10_000;
  resized = [];
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('ResizeObserver', class {
    private readonly notify: () => void;

    constructor(callback: () => void) {
      this.notify = callback;
    }

    observe(target: Element): void {
      resized.push({ target, notify: this.notify });
    }

    unobserve(): void {}

    disconnect(): void {}
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A child added to the rows, as a table does when its rows are replaced. */
const replaceRows = (rows: HTMLElement): void => {
  rows.append(document.createElement('span'));
};

const wait = (ms: number): void => {
  now += ms;
};

/** jsdom lays nothing out: the scroll geometry a test needs is set on the element itself. */
const shape = (element: HTMLElement, { scrollHeight, clientHeight }: { scrollHeight: number, clientHeight: number }): void => {
  Object.defineProperty(element, 'scrollHeight', { configurable: true, value: scrollHeight });
  Object.defineProperty(element, 'clientHeight', { configurable: true, value: clientHeight });
  element.style.overflowY = 'auto';
};

const scrollTo = (element: HTMLElement, top: number): void => {
  element.scrollTop = top;
  fireEvent.scroll(element);
};

const isAway = (): boolean => screen.getByTestId('scroll-away-header').hasAttribute('inert');

const renderLayout = (): HTMLElement => {
  render(
    <ScrollAwayHeaderLayout header={<p>Figures</p>}>
      <div data-testid="rows" />
    </ScrollAwayHeaderLayout>,
  );
  const rows = screen.getByTestId('rows');
  shape(rows, { scrollHeight: 2000, clientHeight: 400 });
  return rows;
};

describe('ScrollAwayHeaderLayout', () => {
  it('should keep the header while the rows are at their top', () => {
    const rows = renderLayout();

    scrollTo(rows, 0);

    expect(isAway()).toBe(false);
  });

  it('should fold the header once the rows are scrolled and keep it folded back at their top', () => {
    const rows = renderLayout();

    scrollTo(rows, 12);
    expect(isAway()).toBe(true);

    scrollTo(rows, 300);
    expect(isAway()).toBe(true);

    scrollTo(rows, 0);
    expect(isAway()).toBe(true);
  });

  it('should bring the header back once the reader keeps wheeling up at the top of the rows', () => {
    const rows = renderLayout();
    scrollTo(rows, 300);
    scrollTo(rows, 0);
    wait(300);

    fireEvent.wheel(rows, { deltaY: -100 });
    expect(isAway()).toBe(true);

    wait(50);
    fireEvent.wheel(rows, { deltaY: -100 });
    expect(isAway()).toBe(false);
  });

  it('should not count the wheel still turning as the rows reach their top', () => {
    const rows = renderLayout();
    scrollTo(rows, 300);
    scrollTo(rows, 0);

    wait(50);
    fireEvent.wheel(rows, { deltaY: -100 });
    wait(50);
    fireEvent.wheel(rows, { deltaY: -100 });

    expect(isAway()).toBe(true);
  });

  it('should not add up pulls that are separate gestures', () => {
    const rows = renderLayout();
    scrollTo(rows, 300);
    scrollTo(rows, 0);
    wait(300);

    fireEvent.wheel(rows, { deltaY: -100 });
    wait(2000);
    fireEvent.wheel(rows, { deltaY: -100 });

    expect(isAway()).toBe(true);
  });

  it('should bring the header back on an up key pressed with the rows at their top', () => {
    const rows = renderLayout();
    scrollTo(rows, 300);

    fireEvent.keyDown(document.body, { key: 'Home' });
    expect(isAway()).toBe(true);

    scrollTo(rows, 0);
    fireEvent.keyDown(document.body, { key: 'ArrowUp' });
    expect(isAway()).toBe(false);
  });

  it('should leave an up key typed in a field of the page alone', () => {
    render(
      <ScrollAwayHeaderLayout header={<p>Figures</p>}>
        <input aria-label="Search" />
        <div data-testid="rows" />
      </ScrollAwayHeaderLayout>,
    );
    const rows = screen.getByTestId('rows');
    shape(rows, { scrollHeight: 2000, clientHeight: 400 });
    scrollTo(rows, 300);
    scrollTo(rows, 0);

    fireEvent.keyDown(screen.getByLabelText('Search'), { key: 'Home' });

    expect(isAway()).toBe(true);
  });

  it('should keep the header when folding it would leave the rows nothing to scroll', () => {
    render(
      <ScrollAwayHeaderLayout header={<p>Figures</p>}>
        <div data-testid="rows" />
      </ScrollAwayHeaderLayout>,
    );
    const rows = screen.getByTestId('rows');
    shape(rows, { scrollHeight: 420, clientHeight: 400 });

    scrollTo(rows, 12);

    expect(isAway()).toBe(false);
  });

  it('should ignore a scroller that only moves sideways', () => {
    render(
      <ScrollAwayHeaderLayout header={<p>Figures</p>}>
        <div data-testid="wide" />
      </ScrollAwayHeaderLayout>,
    );
    const wide = screen.getByTestId('wide');
    shape(wide, { scrollHeight: 400, clientHeight: 400 });

    scrollTo(wide, 0);
    wide.scrollLeft = 80;
    fireEvent.scroll(wide);

    expect(isAway()).toBe(false);
  });

  it('should ignore a scroller inside the rows while they are scrolled', () => {
    render(
      <ScrollAwayHeaderLayout header={<p>Figures</p>}>
        <div data-testid="rows"><div data-testid="unfolded" /></div>
      </ScrollAwayHeaderLayout>,
    );
    const rows = screen.getByTestId('rows');
    const unfolded = screen.getByTestId('unfolded');
    shape(rows, { scrollHeight: 2000, clientHeight: 400 });
    shape(unfolded, { scrollHeight: 900, clientHeight: 200 });
    scrollTo(rows, 300);

    scrollTo(unfolded, 0);

    expect(isAway()).toBe(true);
  });

  it('should bring the header back when the scrolled rows are replaced', async () => {
    const Page = () => {
      const [generation, setGeneration] = useState(0);
      return (
        <ScrollAwayHeaderLayout header={<p>Figures</p>}>
          <button type="button" onClick={() => setGeneration(generation + 1)}>Reload</button>
          <div key={generation} data-testid="rows" />
        </ScrollAwayHeaderLayout>
      );
    };
    render(<Page />);
    const rows = screen.getByTestId('rows');
    shape(rows, { scrollHeight: 2000, clientHeight: 400 });
    scrollTo(rows, 300);
    expect(isAway()).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));

    await waitFor(() => expect(isAway()).toBe(false));
  });

  it('should scroll the rows on a wheel over the header', () => {
    const rows = renderLayout();

    fireEvent.wheel(screen.getByText('Figures'), { deltaY: 100 });

    expect(rows.scrollTop).toBe(100);
  });

  it('should leave a wheel over the rows to the browser', () => {
    const rows = renderLayout();

    fireEvent.wheel(rows, { deltaY: 100 });

    expect(rows.scrollTop).toBe(0);
  });

  it('should bring the header back when the rows are narrowed until they fit', async () => {
    const rows = renderLayout();
    scrollTo(rows, 300);

    shape(rows, { scrollHeight: 120, clientHeight: 400 });
    replaceRows(rows);

    await waitFor(() => expect(isAway()).toBe(false));
  });

  it('should keep the header folded on another page of the rows too short to scroll', async () => {
    const rows = renderLayout();
    scrollTo(rows, 300);

    markRowsPageChange(rows);
    shape(rows, { scrollHeight: 40, clientHeight: 400 });
    replaceRows(rows);
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });

    expect(isAway()).toBe(true);
  });

  it('should bring the header back once the reader, past a page change, narrows the rows', async () => {
    const rows = renderLayout();
    scrollTo(rows, 300);
    markRowsPageChange(rows);
    shape(rows, { scrollHeight: 2000, clientHeight: 400 });

    fireEvent.pointerDown(screen.getByTestId('rows'));
    shape(rows, { scrollHeight: 40, clientHeight: 400 });
    replaceRows(rows);

    await waitFor(() => expect(isAway()).toBe(false));
  });

  it('should bring the header back when a taller viewport leaves the rows nothing to scroll', () => {
    const rows = renderLayout();
    scrollTo(rows, 300);
    expect(isAway()).toBe(true);

    shape(rows, { scrollHeight: 400, clientHeight: 900 });
    act(() => {
      resized.filter(({ target }) => target.contains(rows)).forEach(({ notify }) => notify());
    });

    expect(isAway()).toBe(false);
  });

  it('should render the list alone when there is no header', () => {
    render(
      <ScrollAwayHeaderLayout header={false}>
        <div data-testid="rows" />
      </ScrollAwayHeaderLayout>,
    );

    expect(screen.queryByTestId('scroll-away-header')).toBeNull();
    expect(screen.getByTestId('rows')).toBeTruthy();
  });
});
