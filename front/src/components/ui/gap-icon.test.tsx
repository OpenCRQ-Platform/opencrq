/** @vitest-environment jsdom */
import { ICON_NAMES } from '@filigran/design-system';
import type { IconName } from '@filigran/design-system';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, expectTypeOf, it } from 'vitest';
import type { GapIconName } from './gap-icon';
import { AnyIcon, GAP_ICONS, GapIcon } from './gap-icon';

afterEach(() => {
  cleanup();
});

const isGapIconName = (name: string): name is GapIconName => Object.hasOwn(GAP_ICONS, name);

const svgOf = (container: HTMLElement): SVGElement => {
  const svg = container.querySelector('svg');
  if (!svg) {
    throw new Error('no svg rendered');
  }
  return svg;
};

describe('GapIcon', () => {
  it('should draw the glyph at the requested design system size, decorative by default', () => {
    const { container } = render(<GapIcon name="server-off" size={16} />);
    const svg = svgOf(container);

    expect(svg.getAttribute('width')).toBe('16');
    expect(svg.getAttribute('height')).toBe('16');
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.classList.contains('lucide-server-off')).toBe(true);
    expect(svg.classList.contains('size-4')).toBe(true);
  });

  it.each([[16, 'size-4'], [20, 'size-5'], [24, 'size-6']] as const)('should map size %i to %s like the design system Icon does', (size, sizeClass) => {
    const { container } = render(<GapIcon name="globe" size={size} />);

    expect(svgOf(container).classList.contains(sizeClass)).toBe(true);
  });

  it('should keep the caller class next to the size class', () => {
    const { container } = render(<GapIcon name="globe" size={20} className="text-filigran-brand-primary" />);

    expect(svgOf(container).classList.contains('text-filigran-brand-primary')).toBe(true);
    expect(svgOf(container).classList.contains('size-5')).toBe(true);
  });

  it('should expose a standalone meaningful glyph as an image with its label', () => {
    render(<GapIcon name="user-round" size={16} aria-label="Human identity" />);

    expect(screen.getByRole('img', { name: 'Human identity' })).not.toBeNull();
  });

  it.each(Object.keys(GAP_ICONS).filter(isGapIconName))('should draw %s', (name) => {
    const { container } = render(<GapIcon name={name} size={24} />);

    expect(svgOf(container).classList.contains(`lucide-${name}`)).toBe(true);
  });
});

describe('GAP_ICONS', () => {
  it('should hold no glyph the design system ships, so a bump that adds one is noticed', () => {
    expect(Object.keys(GAP_ICONS).filter((name) => (ICON_NAMES as ReadonlyArray<string>).includes(name))).toEqual([]);
    expectTypeOf<Extract<GapIconName, IconName>>().toBeNever();
  });
});

describe('AnyIcon', () => {
  it('should draw a design system name with the design system Icon', () => {
    const { container } = render(<AnyIcon name="shield" size={16} className="text-filigran-brand-primary" />);
    const svg = svgOf(container);

    expect(svg.classList.contains('lucide-shield')).toBe(true);
    expect(svg.classList.contains('size-4')).toBe(true);
    expect(svg.classList.contains('text-filigran-brand-primary')).toBe(true);
    expect(svg.getAttribute('aria-hidden')).toBe('true');
  });

  it('should draw a gap name with the stopgap glyph', () => {
    const { container } = render(<AnyIcon name="factory" size={20} />);

    expect(svgOf(container).classList.contains('lucide-factory')).toBe(true);
    expect(svgOf(container).classList.contains('size-5')).toBe(true);
  });

  it('should carry the accessible label to either kind of glyph', () => {
    render(
      <>
        <AnyIcon name="shield" size={16} aria-label="Design system" />
        <AnyIcon name="factory" size={16} aria-label="Gap" />
      </>,
    );

    expect(screen.getByRole('img', { name: 'Design system' })).not.toBeNull();
    expect(screen.getByRole('img', { name: 'Gap' })).not.toBeNull();
  });
});
