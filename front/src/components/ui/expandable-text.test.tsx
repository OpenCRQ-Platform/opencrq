/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ExpandableText } from './expandable-text';

const TEXT = 'First paragraph.\n\nSecond paragraph.';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const stubResizeObserver = () => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  });
};

const findText = (container: HTMLElement) => {
  const element = container.querySelector<HTMLElement>('[id]');
  if (!element) {
    throw new Error('The text element is missing.');
  }
  return element;
};

describe('ExpandableText', () => {
  it('should keep the line breaks of its text', () => {
    stubResizeObserver();
    const { container } = render(<ExpandableText text={TEXT} />);

    const element = findText(container);

    expect(element.textContent).toBe(TEXT);
    expect(element.classList.contains('whitespace-pre-wrap')).toBe(true);
  });

  it('should still clamp the folded text', () => {
    stubResizeObserver();
    const { container } = render(<ExpandableText text={TEXT} lineClamp={5} />);

    const element = findText(container);

    expect(element.classList.contains('line-clamp-(--line-clamp)')).toBe(true);
    expect(element.style.getPropertyValue('--line-clamp')).toBe('5');
  });

  it('should lift the clamp when expanded', () => {
    stubResizeObserver();
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(100);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    const { container } = render(<ExpandableText text={TEXT} />);

    fireEvent.click(screen.getByRole('button', { name: 'Read more' }));

    const element = findText(container);
    expect(element.classList.contains('line-clamp-none')).toBe(true);
    expect(element.classList.contains('whitespace-pre-wrap')).toBe(true);
  });
});
