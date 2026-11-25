import { describe, expect, it } from 'vitest';
import { canonicalLinkRoles, SUPPORT_TO_PRIMARY_LINK_ROLES } from '@app/module/client';
import { linkRoleSortKey, linkRolesPresent, securityCriteriaOrder, toggleLinkRole } from './link-roles-utils';

describe('securityCriteriaOrder', () => {
  it('should follow the CIA triad in English', () => {
    expect(securityCriteriaOrder('en')).toEqual(['confidentiality', 'integrity', 'availability', 'traceability']);
  });

  it('should follow DICT in French', () => {
    expect(securityCriteriaOrder('fr')).toEqual(['availability', 'integrity', 'confidentiality', 'traceability']);
  });
});

describe('toggleLinkRole', () => {
  it('should replace unknown with the first role picked', () => {
    expect(toggleLinkRole(['unknown'], 'stores')).toEqual(['stores']);
  });

  it('should add a role beside the ones already picked, in the list order', () => {
    expect(toggleLinkRole(['processes'], 'stores')).toEqual(['stores', 'processes']);
  });

  it('should remove a role picked again', () => {
    expect(toggleLinkRole(['stores', 'processes'], 'stores')).toEqual(['processes']);
  });

  it('should fall back to unknown when the last role is cleared', () => {
    expect(toggleLinkRole(['stores'], 'stores')).toEqual(['unknown']);
  });

  it('should clear every other role when unknown is picked', () => {
    expect(toggleLinkRole(['stores', 'transmits'], 'unknown')).toEqual(['unknown']);
  });
});

describe('linkRolesPresent and linkRoleSortKey', () => {
  it('lists the roles the links carry in the canonical order, and sorts a link by its first one', () => {
    const links = [{ roles: ['transmits' as const] }, { roles: ['stores' as const, 'processes' as const] }];

    expect(linkRolesPresent(links)).toEqual(canonicalLinkRoles(['transmits', 'stores', 'processes']));
    expect(linkRoleSortKey(['transmits'])).toBe(SUPPORT_TO_PRIMARY_LINK_ROLES.indexOf('transmits'));
    expect(linkRoleSortKey(['transmits', 'stores'])).toBe(Math.min(SUPPORT_TO_PRIMARY_LINK_ROLES.indexOf('transmits'), SUPPORT_TO_PRIMARY_LINK_ROLES.indexOf('stores')));
  });
});
