import type { SecurityNeedLevel } from '../primary-assets/constants';
import type { DeclaredCriticality } from '../supporting-assets/constants';
import type { CriterionInheritance, SecurityCriterion, SupportToPrimaryLinkRole } from './link-roles';
import { SECURITY_NEED_LEVELS } from '../primary-assets/constants';
import { inheritedCriteriaOfRoles, LINK_ROLE_INHERITANCE, SECURITY_CRITERIA } from './link-roles';

export type CriterionLevels = Record<SecurityCriterion, SecurityNeedLevel | null>;

export const NO_DERIVED_LEVELS: CriterionLevels = { availability: null, integrity: null, confidentiality: null, traceability: null };

/** `lower` passes one level less, low and not applicable giving not applicable; `none` and an empty need pass nothing. */
export const passedLevel = (need: SecurityNeedLevel | null, inheritance: CriterionInheritance): SecurityNeedLevel | null => {
  if (need === null || inheritance === 'none') {
    return null;
  }
  if (inheritance === 'full') {
    return need;
  }
  return SECURITY_NEED_LEVELS[Math.max(0, SECURITY_NEED_LEVELS.indexOf(need) - 1)];
};

/** What one direct link passes to its supporting asset, its roles combined by the strongest first. */
export const derivedLevelsOfLink = (needs: CriterionLevels, roles: ReadonlyArray<SupportToPrimaryLinkRole>): CriterionLevels => {
  const inherited = inheritedCriteriaOfRoles(roles);
  return {
    availability: passedLevel(needs.availability, inherited.availability),
    integrity: passedLevel(needs.integrity, inherited.integrity),
    confidentiality: passedLevel(needs.confidentiality, inherited.confidentiality),
    traceability: passedLevel(needs.traceability, inherited.traceability),
  };
};

const levelRank = (level: SecurityNeedLevel | null): number => (level === null ? -1 : SECURITY_NEED_LEVELS.indexOf(level));

/** The two scales read into each other by name; not applicable has no criticality. */
export const criticalityOfNeedLevel = (level: SecurityNeedLevel | null): DeclaredCriticality | null =>
  (level === null || level === 'not_applicable' ? null : level);

/** One primary asset's direct link to the supporting asset, with the levels the reach job derived from it. */
export interface DerivedLevelsRow {
  primaryAssetId: string,
  primaryAssetName: string,
  roles: ReadonlyArray<SupportToPrimaryLinkRole>,
  levels: CriterionLevels,
}

export interface DerivedCriterionOrigin {
  primaryAssetId: string,
  primaryAssetName: string,
  /** The link's roles that pass the level on this criterion, a weaker role on the same link left out. */
  roles: Array<SupportToPrimaryLinkRole>,
}

export interface DerivedCriterion {
  criterion: SecurityCriterion,
  level: SecurityNeedLevel,
  /** Every primary asset passing that level, by name. */
  origins: Array<DerivedCriterionOrigin>,
}

export interface DerivedCriticality {
  /** The highest criterion read as a criticality, null when every derived level is empty or not applicable. */
  level: DeclaredCriticality | null,
  /** The criterion giving `level`, the first in `SECURITY_CRITERIA` order on a tie. */
  criterion: SecurityCriterion | null,
  criteria: Array<DerivedCriterion>,
}

const rolesPassing = (roles: ReadonlyArray<SupportToPrimaryLinkRole>, criterion: SecurityCriterion): Array<SupportToPrimaryLinkRole> => {
  const strongest = inheritedCriteriaOfRoles(roles)[criterion];
  return roles.filter((role) => LINK_ROLE_INHERITANCE[role][criterion] === strongest);
};

/** Per criterion, the highest level over every primary asset, and which primary assets and roles give it. */
export const summarizeDerivedCriticality = (rows: ReadonlyArray<DerivedLevelsRow>): DerivedCriticality => {
  const byName = [...rows].sort((a, b) => a.primaryAssetName.localeCompare(b.primaryAssetName) || a.primaryAssetId.localeCompare(b.primaryAssetId));
  const criteria = SECURITY_CRITERIA.flatMap((criterion): Array<DerivedCriterion> => {
    const best = byName.reduce<SecurityNeedLevel | null>((acc, row) => (levelRank(row.levels[criterion]) > levelRank(acc) ? row.levels[criterion] : acc), null);
    if (best === null) {
      return [];
    }
    const origins = byName.filter((row) => row.levels[criterion] === best).map((row) => ({
      primaryAssetId: row.primaryAssetId,
      primaryAssetName: row.primaryAssetName,
      roles: rolesPassing(row.roles, criterion),
    }));
    return [{ criterion, level: best, origins }];
  });
  const top = criteria.reduce<DerivedCriterion | null>((acc, entry) => (
    criticalityOfNeedLevel(entry.level) !== null && levelRank(entry.level) > levelRank(acc?.level ?? null) ? entry : acc
  ), null);
  return { level: criticalityOfNeedLevel(top?.level ?? null), criterion: top?.criterion ?? null, criteria };
};
