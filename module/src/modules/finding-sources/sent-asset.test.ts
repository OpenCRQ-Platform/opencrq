import { describe, expect, it } from 'vitest';
import { UNAPPLIED_SENT_MAX_LENGTH } from './constants';
import { sentHintsText, sentSourceAssetIdText } from './sent-asset';

describe('sentHintsText', () => {
  it('writes the hints sent as name=value pairs, leaving out the empty ones', () => {
    expect(sentHintsText({ hostname: ' web ', fqdn: null, cloudId: '', macAddresses: ['aa:bb', 'cc:dd'] })).toBe('hostname=web, macAddresses=aa:bb cc:dd');
  });

  it('reads no hints as nothing', () => {
    expect(sentHintsText(null)).toBeNull();
    expect(sentHintsText({ hostname: null, macAddresses: [] })).toBeNull();
  });

  it('cuts what it keeps to its bound', () => {
    expect(sentHintsText({ hostname: 'h'.repeat(2048) })).toHaveLength(UNAPPLIED_SENT_MAX_LENGTH);
    expect(sentSourceAssetIdText('s'.repeat(2048))).toHaveLength(UNAPPLIED_SENT_MAX_LENGTH);
    expect(sentSourceAssetIdText(null)).toBeNull();
  });
});
