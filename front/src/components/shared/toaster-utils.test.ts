import { describe, expect, it } from 'vitest';
import { toSnackbarProps } from './toaster-utils';

describe('toSnackbarProps', () => {
  it('should read a toast with no variant as a success', () => {
    expect(toSnackbarProps({ description: 'Saved.' }).severity).toBe('success');
    expect(toSnackbarProps({ variant: 'default', description: 'Saved.' }).severity).toBe('success');
  });

  it.each(['destructive', 'error'] as const)('should read the %s variant as an error', (variant) => {
    expect(toSnackbarProps({ variant, description: 'Failed.' }).severity).toBe('error');
  });

  it('should read the info variant as an info', () => {
    expect(toSnackbarProps({ variant: 'info', description: 'FYI.' }).severity).toBe('info');
  });

  it('should make a lone description the title, since the message is the primary line', () => {
    expect(toSnackbarProps({ description: 'Saved.' })).toMatchObject({ title: 'Saved.', description: undefined });
  });

  it('should keep the title and the description apart when both are given', () => {
    expect(toSnackbarProps({ title: 'Error', description: 'Something broke.' })).toMatchObject({ title: 'Error', description: 'Something broke.' });
  });
});
