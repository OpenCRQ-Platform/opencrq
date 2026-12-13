import { describe, expect, it } from 'vitest';
import { sourceTypeRefusal } from './finding-sources-utils';

describe('sourceTypeRefusal', () => {
  it('takes a short lower case name', () => {
    expect(sourceTypeRefusal('acme-scanner_2')).toBeNull();
  });

  it('refuses a malformed name', () => {
    expect(sourceTypeRefusal('Acme')).toBe('malformed');
    expect(sourceTypeRefusal('a')).toBe('malformed');
    expect(sourceTypeRefusal('acme:scanner')).toBe('malformed');
  });

  it('refuses the platform\'s own sources and the filter\'s value for no source', () => {
    for (const reserved of ['openaev', 'xtm_one', 'microsoft_graph', 'manual', 'user']) {
      expect(sourceTypeRefusal(reserved)).toBe('reserved');
    }
  });
});
