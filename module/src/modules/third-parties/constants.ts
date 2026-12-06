import type { SupportToPrimaryLinkRole } from '../asset-dependencies/link-roles';
import type { IntegrationSource } from '../integration-settings/constants';

/** The roles by which an endpoint carries a primary asset's data out to its third party. */
export const THIRD_PARTY_DATA_LINK_ROLES = ['transmits', 'stores'] as const satisfies ReadonlyArray<SupportToPrimaryLinkRole>;

/** Endpoints come from OpenAEV alone: its post-quantum TLS check attaches its results to assets only. */
export const THIRD_PARTY_ENDPOINT_SOURCE = 'openaev' satisfies IntegrationSource;

/** XTM One's vocabulary for the organizations it tracks: a provider covers the supplier of goods and the service provider alike. */
export const THIRD_PARTY_RELATIONSHIPS = ['provider', 'customer', 'partner', 'subsidiary'] as const;
export type ThirdPartyRelationship = typeof THIRD_PARTY_RELATIONSHIPS[number];

export const THIRD_PARTY_DOMAINS_MAX_COUNT = 100;
/** What a typed domain may hold before normalization, a pasted URL included. */
export const THIRD_PARTY_DOMAIN_INPUT_MAX_LENGTH = 2048;

export const THIRD_PARTY_NAME_MAX_LENGTH = 200;
export const THIRD_PARTY_DESCRIPTION_MAX_LENGTH = 4000;
export const THIRD_PARTY_SEARCH_LIMIT = 50;
export const THIRD_PARTY_SEARCH_MAX_LENGTH = 200;
export const THIRD_PARTY_LATEST_CLAIMS_LIMIT = 20;
