import { describe, expect, it } from 'vitest';
import { cn } from './cn';

describe('cn', () => {
  it('should keep a Named Style size when a colour class follows it', () => {
    expect(cn('text-title-md', 'text-feedback-error-primary')).toBe('text-title-md text-feedback-error-primary');
    expect(cn('text-content-compact', 'text-default-secondary')).toBe('text-content-compact text-default-secondary');
  });

  it('should keep a Named Style size when the colour comes first', () => {
    expect(cn('text-default-secondary', 'text-content-compact')).toBe('text-default-secondary text-content-compact');
  });

  it('should let the last of two sizes win', () => {
    expect(cn('text-content-base', 'text-content-compact')).toBe('text-content-compact');
    expect(cn('text-title-md', 'text-4')).toBe('text-4');
  });

  it('should let the last of two colours win, the design system semantic ones included', () => {
    expect(cn('text-default-secondary', 'text-default-primary')).toBe('text-default-primary');
    expect(cn('text-default-secondary', 'text-default-primary')).toBe('text-default-primary');
  });

  it('should still merge the plain utilities', () => {
    expect(cn('px-2', 'px-4', 'font-medium', 'font-bold')).toBe('px-4 font-bold');
  });
});
