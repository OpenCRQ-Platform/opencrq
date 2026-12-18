import { i18n } from '@lingui/core';
import { beforeAll, describe, expect, it } from 'vitest';
import { thirdPartyRequestText } from './third-party-request-text';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

describe('thirdPartyRequestText', () => {
  it('should list each failing endpoint with its check date and its defects', () => {
    const text = thirdPartyRequestText([
      {
        name: 'ingest.partner.example',
        derivedName: null,
        checkedAt: new Date('2026-11-02T10:00:00Z'),
        misconfigurations: [{ kind: null, name: 'Hybrid key exchange' }, { kind: null, name: 'TLS 1.3 supported' }],
      },
      { name: null, derivedName: 'sftp-01', checkedAt: new Date('2026-11-03T10:00:00Z'), misconfigurations: [] },
    ]);

    expect(text).toContain('- ingest.partner.example (checked on Nov 2, 2026): Hybrid key exchange; TLS 1.3 supported');
    expect(text).toContain('- sftp-01 (checked on Nov 3, 2026): fails the post-quantum TLS check');
  });

  it('should carry no figure of the tenant\'s risk', () => {
    const text = thirdPartyRequestText([{ name: 'api', derivedName: null, checkedAt: new Date('2026-11-02T10:00:00Z'), misconfigurations: [] }]);

    expect(text).not.toContain('$');
  });
});
