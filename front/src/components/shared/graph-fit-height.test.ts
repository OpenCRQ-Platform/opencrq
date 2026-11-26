/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest';
import { fitGraphHeight, measureFitHeight } from './graph-fit-height';

describe('fitGraphHeight', () => {
  it('ends the area a gap above the bottom of the room', () => {
    expect(fitGraphHeight(800, 200, 40, 24, 460)).toBe(536);
  });

  it('never goes under the least height', () => {
    expect(fitGraphHeight(500, 200, 40, 24, 460)).toBe(460);
  });
});

describe('measureFitHeight', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  const rect = (top: number, height: number): DOMRect => new DOMRect(0, top, 100, height);

  it('reads the room and the scroll offset of the container the page scrolls in', () => {
    const scroller = document.createElement('div');
    scroller.style.overflowY = 'auto';
    const area = document.createElement('div');
    scroller.append(area);
    document.body.append(scroller);
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 700 });
    scroller.scrollTop = 0;
    scroller.getBoundingClientRect = () => rect(68, 700);
    area.getBoundingClientRect = () => rect(268, 100);
    const unscrolled = measureFitHeight(area, 40, 24, 100);

    scroller.scrollTop = 80;
    area.getBoundingClientRect = () => rect(188, 100);

    expect(measureFitHeight(area, 40, 24, 100)).toBe(unscrolled);
  });
});
