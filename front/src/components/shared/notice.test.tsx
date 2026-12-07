/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Notice } from './notice';

afterEach(cleanup);

describe('Notice', () => {
  it('should render the title and the body', () => {
    render(<Notice tone="warning" title="Worth a second look">The body</Notice>);
    expect(screen.getByText('Worth a second look')).toBeDefined();
    expect(screen.getByText('The body')).toBeDefined();
  });

  it('should render the action and let it be clicked', () => {
    const onClick = vi.fn();
    render(<Notice tone="warning" action={<button type="button" onClick={onClick}>Fix it</button>}>The body</Notice>);
    fireEvent.click(screen.getByRole('button', { name: 'Fix it' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('should render a spinner only when busy', () => {
    const { container, rerender } = render(<Notice tone="info" busy>The body</Notice>);
    expect(container.querySelector('.lucide-loader-circle')).not.toBeNull();
    rerender(<Notice tone="info">The body</Notice>);
    expect(container.querySelector('.lucide-loader-circle')).toBeNull();
  });

  it('should put the role on the root when given', () => {
    render(<Notice tone="info" role="status">The body</Notice>);
    expect(screen.getByRole('status').textContent).toBe('The body');
  });

  it('should open by default, hide the body on a click on the title and show it on a second', () => {
    render(<Notice tone="warning" title="Missing data" collapsible>The body</Notice>);
    expect(screen.queryByText('The body')).not.toBeNull();
    fireEvent.click(screen.getByText('Missing data'));
    expect(screen.queryByText('The body')).toBeNull();
    fireEvent.click(screen.getByText('Missing data'));
    expect(screen.queryByText('The body')).not.toBeNull();
  });

  it('should colour the rule and the title by tone', () => {
    const { container, rerender } = render(<Notice tone="info" title="Recomputing">Info</Notice>);
    expect(container.firstElementChild?.className).toContain('border-l-filigran-brand-primary');
    expect(screen.getByText('Recomputing').className).toContain('text-filigran-brand-primary');
    rerender(<Notice tone="warning" title="Worth a second look">Warning</Notice>);
    expect(container.firstElementChild?.className).toContain('border-l-feedback-warning-primary');
    expect(screen.getByText('Worth a second look').className).toContain('text-feedback-warning-primary');
  });

  it('should colour the collapsible title by tone', () => {
    const { rerender } = render(<Notice tone="warning" title="Missing data" collapsible>The body</Notice>);
    expect(screen.getByText('Missing data').className).toContain('text-feedback-warning-primary');
    rerender(<Notice tone="info" title="Missing data" collapsible>The body</Notice>);
    expect(screen.getByText('Missing data').className).toContain('text-filigran-brand-primary');
  });
});
