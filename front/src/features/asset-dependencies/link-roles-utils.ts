import type { SecurityCriterion, SupportToPrimaryLinkRole } from '@app/module/client';
import { canonicalLinkRoles, SECURITY_CRITERIA, SUPPORT_TO_PRIMARY_LINK_ROLES, UNKNOWN_LINK_ROLE } from '@app/module/client';

const CIA_ORDER: ReadonlyArray<SecurityCriterion> = ['confidentiality', 'integrity', 'availability', 'traceability'];

/** French readers expect the DICT order, English ones the CIA triad of ISO/IEC 27000. */
export const securityCriteriaOrder = (locale: string): ReadonlyArray<SecurityCriterion> =>
  (locale.startsWith('fr') ? SECURITY_CRITERIA : CIA_ORDER);

/**
 * The selection after one role is clicked: picking a role drops `unknown`, picking `unknown` drops
 * every other role, and clearing the last role falls back to `unknown`.
 */
export const toggleLinkRole = (
  selection: ReadonlyArray<SupportToPrimaryLinkRole>,
  role: SupportToPrimaryLinkRole,
): Array<SupportToPrimaryLinkRole> => {
  if (role === UNKNOWN_LINK_ROLE) {
    return [UNKNOWN_LINK_ROLE];
  }
  const known = selection.filter((selected) => selected !== UNKNOWN_LINK_ROLE);
  const next = known.includes(role) ? known.filter((selected) => selected !== role) : [...known, role];
  return next.length === 0 ? [UNKNOWN_LINK_ROLE] : canonicalLinkRoles(next);
};

export const ANY_LINK_ROLE = 'all';

/** The roles the links carry, in the canonical order, which is the filter's. */
export const linkRolesPresent = (links: ReadonlyArray<{ roles: ReadonlyArray<SupportToPrimaryLinkRole> }>): Array<SupportToPrimaryLinkRole> =>
  canonicalLinkRoles([...new Set(links.flatMap((link) => link.roles))]);

/** Sorts a link by the first of its roles in the canonical order, so links sharing a role sit together. */
export const linkRoleSortKey = (roles: ReadonlyArray<SupportToPrimaryLinkRole>): number =>
  Math.min(SUPPORT_TO_PRIMARY_LINK_ROLES.length, ...roles.map((role) => SUPPORT_TO_PRIMARY_LINK_ROLES.indexOf(role)));
