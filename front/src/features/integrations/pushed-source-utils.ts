import type { ConnectorState } from '@app/module/client';

/** The source type XTM One pushes under, which is also the address of its page. */
export const XTM_ONE_SOURCE_TYPE = 'xtm_one';

export const OBSERVATIONS_PATH = '/api/observations';

export const UNAPPLIED_FILTERS = ['all', 'refused', 'asset_unknown'] as const;
export type UnappliedFilter = (typeof UNAPPLIED_FILTERS)[number];

export const unappliedOutcomeOf = (filter: UnappliedFilter): 'refused' | 'asset_unknown' | null => (filter === 'all' ? null : filter);

/** Just added, the page leads with how to connect; once a message arrived, with what it received. */
export const connectionComesFirst = (state: ConnectorState): boolean => state === 'never_received';

export const observationsEndpoint = (origin: string): string => `${origin}${OBSERVATIONS_PATH}`;

/** An outside source names the asset by its OpenCRQ id: a `sourceAssetId` it alone knows matches none. */
export const exampleCall = (endpoint: string): string => [
  `curl -X POST ${endpoint} \\`,
  '  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \\',
  '  -d \'{"messages": [{',
  '    "version": "1.0",',
  '    "id": "dmz-web-01:CVE-2024-38063",',
  '    "observedAt": "2026-12-13T02:10:00Z",',
  '    "asset": { "assetId": "0193f1c2-5b7e-7d2a-9c41-2f6a8e0b4d17" },',
  '    "kind": "vulnerability",',
  '    "subject": { "code": "CVE-2024-38063" },',
  '    "severity": { "level": "critical" }',
  '  }]}\'',
].join('\n');
