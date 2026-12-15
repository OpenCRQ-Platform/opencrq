import { describe, expect, it, vi } from 'vitest';
import type { XtmOneReaderHeaders } from './xtm-providers';

const { logWarn } = vi.hoisted(() => ({ logWarn: vi.fn() }));
vi.mock('../../../utils/logger', () => ({
  createLogger: vi.fn().mockReturnValue({ logWarn }),
}));

const { readXtmOneFindingLinks, xtmOneFindingIdOf } = await import('./xtm-one-finding');

const XTM_ONE = 'https://xtm-one.example.com/';
const FINDING_ID = 'e330d489-026c-4a1b-9c2d-3e4f5a6b7c8d';
const PUSHED = `xtm_one:defender:${FINDING_ID}`;
const READER: XtmOneReaderHeaders = () => Promise.resolve({ Authorization: 'Bearer reader-jwt' });

describe('xtmOneFindingIdOf', () => {
  it('should read the XTM One finding id of the first source XTM One pushed, and nothing from a connector source', () => {
    expect(xtmOneFindingIdOf([null, 'defender-1234', PUSHED])).toBe(FINDING_ID);
    expect(xtmOneFindingIdOf(['defender-1234', null])).toBeNull();
    expect(xtmOneFindingIdOf(['xtm_one:defender:not-a-uuid'])).toBeNull();
  });
});

describe('readXtmOneFindingLinks', () => {
  it('should link the XTM One finding page and every case it joined, read as the reader', async () => {
    const fetchImpl = vi.fn((_url: string, _init: RequestInit) => Promise.resolve(new Response(JSON.stringify({
      id: FINDING_ID,
      cases: [{ id: 'case-1', title: 'React RCE on desktops', state: 'remediating' }, { id: 'case-2' }, { title: 'no id' }],
    }), { status: 200 })));

    const links = await readXtmOneFindingLinks(XTM_ONE, READER, [PUSHED], fetchImpl);

    expect(links).toEqual({
      findingUrl: `https://xtm-one.example.com/ctem/findings/${FINDING_ID}`,
      cases: [
        { id: 'case-1', title: 'React RCE on desktops', state: 'remediating', url: 'https://xtm-one.example.com/ctem/cases/case-1' },
        { id: 'case-2', title: 'case-2', state: 'open', url: 'https://xtm-one.example.com/ctem/cases/case-2' },
      ],
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      `https://xtm-one.example.com/api/v1/exposure-findings/${FINDING_ID}`,
      expect.objectContaining({ headers: { Authorization: 'Bearer reader-jwt', Accept: 'application/json' } }),
    );
  });

  it('should keep the finding link with no cases when XTM One refuses, fails or cannot be signed for', async () => {
    const expected = { findingUrl: `https://xtm-one.example.com/ctem/findings/${FINDING_ID}`, cases: [] };
    const refused = vi.fn(() => Promise.resolve(new Response('{}', { status: 403 })));
    const failing = vi.fn(() => Promise.reject(new Error('down')));

    expect(await readXtmOneFindingLinks(XTM_ONE, READER, [PUSHED], refused)).toEqual(expected);
    expect(await readXtmOneFindingLinks(XTM_ONE, READER, [PUSHED], failing)).toEqual(expected);
    expect(await readXtmOneFindingLinks(XTM_ONE, () => Promise.resolve(null), [PUSHED], failing)).toEqual(expected);
    expect(logWarn).toHaveBeenCalledTimes(1);
  });

  it('should give no links without XTM One or for a finding XTM One did not push', async () => {
    const fetchImpl = vi.fn();

    expect(await readXtmOneFindingLinks(null, READER, [PUSHED], fetchImpl)).toBeNull();
    expect(await readXtmOneFindingLinks(XTM_ONE, READER, ['defender-1234'], fetchImpl)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
