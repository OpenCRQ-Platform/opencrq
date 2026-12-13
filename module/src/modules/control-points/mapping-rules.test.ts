import { describe, expect, it } from 'vitest';
import { hasRegularExpressionBackreference } from './mapping-rules';

describe('hasRegularExpressionBackreference', () => {
  it.each([
    ['(smb) \\1', true],
    ['^(a)(b)\\9$', true],
    ['^a\\\\1$', false],
    ['^a\\\\\\1$', true],
    ['\\d+\\.\\w', false],
    ['tls-\\0', false],
    ['trailing\\', false],
  ])('should read %s as %s', (pattern, expected) => {
    expect(hasRegularExpressionBackreference(pattern)).toBe(expected);
  });
});
