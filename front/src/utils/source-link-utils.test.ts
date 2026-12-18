import { describe, expect, it } from 'vitest';
import { sourceLinkOf } from './source-link-utils';

describe('sourceLinkOf', () => {
  it('keeps an http or https address', () => {
    expect(sourceLinkOf('https://openaev.example.com/admin/findings')).toBe('https://openaev.example.com/admin/findings');
    expect(sourceLinkOf('http://localhost:3001/finding/1')).toBe('http://localhost:3001/finding/1');
  });

  it('drops anything else a source can send', () => {
    expect(sourceLinkOf('javascript:alert(1)')).toBeNull();
    expect(sourceLinkOf('data:text/html,hi')).toBeNull();
    expect(sourceLinkOf('ftp://example.com/file')).toBeNull();
    expect(sourceLinkOf('not a url')).toBeNull();
    expect(sourceLinkOf('/relative/path')).toBeNull();
    expect(sourceLinkOf('')).toBeNull();
    expect(sourceLinkOf(null)).toBeNull();
    expect(sourceLinkOf(undefined)).toBeNull();
  });
});
