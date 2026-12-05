import type { SupportToPrimaryLinkRole } from '../asset-dependencies/link-roles';
import type { IntegrationSource } from '../integration-settings/constants';

/** The roles by which an endpoint carries a primary asset's data out to its supplier. */
export const SUPPLIER_DATA_LINK_ROLES = ['transmits', 'stores'] as const satisfies ReadonlyArray<SupportToPrimaryLinkRole>;

/** Endpoints come from OpenAEV alone: its post-quantum TLS check attaches its results to assets only. */
export const SUPPLIER_ENDPOINT_SOURCE = 'openaev' satisfies IntegrationSource;

export const SUPPLIER_NAME_MAX_LENGTH = 200;
export const SUPPLIER_DESCRIPTION_MAX_LENGTH = 4000;
export const SUPPLIER_SEARCH_LIMIT = 50;
export const SUPPLIER_SEARCH_MAX_LENGTH = 200;
export const SUPPLIER_LATEST_CLAIMS_LIMIT = 20;
