import { SUPPORT_TO_PRIMARY_LINK_ROLES } from '@app/module/client';
import { z } from 'zod';
import { ANY_LINK_ROLE } from './link-roles-utils';
import { ANY_RESOURCE_TYPE, NO_RESOURCE_TYPE } from './primary-to-primary-links-utils';

export const PRIMARY_ASSET_DEPENDENCIES_LIST_SEARCH_DEFAULTS = { resourceType: ANY_RESOURCE_TYPE, role: ANY_LINK_ROLE } as const;

export const primaryAssetDependenciesListSearchSchema = z.object({
  // Which types the links carry is resolved by `resolveOptionFilter`.
  resourceType: z.union([z.literal(ANY_RESOURCE_TYPE), z.literal(NO_RESOURCE_TYPE), z.uuid()]).catch(ANY_RESOURCE_TYPE).default(ANY_RESOURCE_TYPE),
  role: z.union([z.literal(ANY_LINK_ROLE), z.enum(SUPPORT_TO_PRIMARY_LINK_ROLES)]).catch(ANY_LINK_ROLE).default(ANY_LINK_ROLE),
});
