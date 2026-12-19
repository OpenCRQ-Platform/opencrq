import { describe, expect, it } from 'vitest';
import { TLS_PQC_CHECK_NAMES } from './constants';
import { checkPassWording, REPORTED_BY_DEFENDER, REPORTED_BY_OPENAEV, sourceWordsOf, testVerdictWording } from './observation-wording';
import { xtmOneReason } from './xtm-one-adapter';

describe('sourceWordsOf', () => {
  it('leaves out every sentence an adapter writes', () => {
    const written = [
      REPORTED_BY_OPENAEV,
      REPORTED_BY_DEFENDER,
      testVerdictWording('Not prevented', 'EDR'),
      testVerdictWording('Detected', 'SIEM'),
      ...Object.values(TLS_PQC_CHECK_NAMES).flatMap((name) => [checkPassWording(name, null), checkPassWording(name, 8443)]),
      xtmOneReason({ status: 'open', subSource: 'wiz' }),
      xtmOneReason({ status: 'fixed', subSource: 'github' }),
      xtmOneReason({ status: 'withdrawn', subSource: 'wiz' }),
    ];
    expect(written.map(sourceWordsOf)).toEqual(written.map(() => null));
  });

  it('keeps what the source wrote itself', () => {
    expect(sourceWordsOf('Credentials dumped from LSASS, no block.')).toBe('Credentials dumped from LSASS, no block.');
    expect(sourceWordsOf('legacy TLSv1.0 accepted on 443')).toBe('legacy TLSv1.0 accepted on 443');
  });

  it('reads a blank evidence as none', () => {
    expect(sourceWordsOf(null)).toBeNull();
    expect(sourceWordsOf('  ')).toBeNull();
  });
});
