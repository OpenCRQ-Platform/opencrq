import type { SupportToPrimaryLinkRole } from '../asset-dependencies/link-roles';
import type { IntegrationSource } from '../integration-settings/constants';

/** The roles by which an endpoint carries a primary asset's data out to its third party. */
export const THIRD_PARTY_DATA_LINK_ROLES = ['transmits', 'stores'] as const satisfies ReadonlyArray<SupportToPrimaryLinkRole>;

/** Endpoints come from OpenAEV alone: its post-quantum TLS check attaches its results to assets only. */
export const THIRD_PARTY_ENDPOINT_SOURCE = 'openaev' satisfies IntegrationSource;

export const THIRD_PARTY_NAME_MAX_LENGTH = 200;
export const THIRD_PARTY_DESCRIPTION_MAX_LENGTH = 4000;
export const THIRD_PARTY_SEARCH_LIMIT = 50;
export const THIRD_PARTY_SEARCH_MAX_LENGTH = 200;
export const THIRD_PARTY_LATEST_CLAIMS_LIMIT = 20;
