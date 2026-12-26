/** What joined two reports of one asset, strongest first within a family. Only `hostname` is a name alone. */
export const ASSET_MATCH_KEYS = [
  'defenderId',
  'hardwareUuid',
  'directoryDeviceId',
  'cloudVmId',
  'cloudResourceId',
  'macAddress',
  'hostnameAndAddress',
  'aiEndpoint',
  'applicationAddress',
  'directoryAccount',
  'externalReference',
  'hostname',
] as const;
export type AssetMatchKey = (typeof ASSET_MATCH_KEYS)[number];

export interface AssetMatch {
  assetId: string,
  key: AssetMatchKey,
}
