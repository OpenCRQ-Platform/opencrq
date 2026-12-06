import { StructuredError } from '@app/utils';

export class ThirdPartyEndpointNotFromOpenaevError extends StructuredError {
  override readonly name: string = 'ThirdPartyEndpointNotFromOpenaevError';

  override readonly reason: string = 'THIRD_PARTY_ENDPOINT_NOT_FROM_OPENAEV';

  constructor(supportingAssetIds: Array<string>) {
    super('A third-party endpoint must be an asset OpenAEV reports', { data: { supportingAssetIds } });
  }
}

export class UnknownThreatIntelOrganizationError extends StructuredError {
  override readonly name: string = 'UnknownThreatIntelOrganizationError';

  override readonly reason: string = 'UNKNOWN_THREAT_INTEL_ORGANIZATION';

  constructor(stixId: string) {
    super('No organization of the threat intelligence mirror has this id', { data: { stixId } });
  }
}
