import { describe, expect, it } from 'vitest';
import { normalizeThirdPartyDomain, normalizeThirdPartyDomains } from './domains';

describe('normalizeThirdPartyDomain', () => {
  it.each([
    ['ledgerline.io', 'ledgerline.io'],
    ['  Ledgerline.IO  ', 'ledgerline.io'],
    ['https://www.ledgerline.io', 'www.ledgerline.io'],
    ['HTTP://api.ledgerline.io:8443/v1/export?full=1#top', 'api.ledgerline.io'],
    ['ledgerline.io.', 'ledgerline.io'],
    ['ftp://user:secret@files.ledgerline.io/', 'files.ledgerline.io'],
    ['xn--socit-esab.fr', 'xn--socit-esab.fr'],
    ['société.fr', 'xn--socit-esab.fr'],
    ['a-b.c-d.co.uk', 'a-b.c-d.co.uk'],
  ])('should read %s as %s', (input, expected) => {
    expect(normalizeThirdPartyDomain(input)).toBe(expected);
  });

  it.each([
    '',
    '   ',
    'localhost',
    '192.168.1.10',
    '*.ledgerline.io',
    'ledger line.io',
    'ledger_line.io',
    '-ledgerline.io',
    'ledgerline-.io',
    'ledgerline..io',
    'https://',
    `${'a'.repeat(64)}.io`,
    `${'abcdefghi.'.repeat(26)}io`,
  ])('should refuse %j', (input) => {
    expect(normalizeThirdPartyDomain(input)).toBeNull();
  });
});

describe('normalizeThirdPartyDomains', () => {
  it('should drop the duplicates the normalization reveals, keeping the first place of each', () => {
    expect(normalizeThirdPartyDomains(['b.io', 'A.io', 'https://b.io/', 'a.io'])).toEqual({ domains: ['b.io', 'a.io'], invalid: [] });
  });

  it('should return the inputs that name no host as they were typed', () => {
    expect(normalizeThirdPartyDomains(['a.io', 'Not A Domain', 'localhost'])).toEqual({ domains: ['a.io'], invalid: ['Not A Domain', 'localhost'] });
  });
});
