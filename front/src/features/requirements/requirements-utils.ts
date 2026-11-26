import { includesFolded } from '@app/utils/text-fold';
import { ANY_INTERESTED_PARTY, isOwedTo, namesInterestedParty } from '../interested-parties/interested-parties-utils';

export const REQUIREMENT_CRITERIA = ['confidentiality', 'integrity', 'availability'] as const;
export type RequirementCriterion = (typeof REQUIREMENT_CRITERIA)[number];

interface ProtectedCriteria {
  protectsConfidentiality: boolean,
  protectsIntegrity: boolean,
  protectsAvailability: boolean,
}

const PROTECTS_FIELD = {
  confidentiality: 'protectsConfidentiality',
  integrity: 'protectsIntegrity',
  availability: 'protectsAvailability',
} as const satisfies Record<RequirementCriterion, keyof ProtectedCriteria>;

export const protectsField = (criterion: RequirementCriterion): keyof ProtectedCriteria => PROTECTS_FIELD[criterion];

export const protectedCriteria = (row: ProtectedCriteria): Array<RequirementCriterion> =>
  REQUIREMENT_CRITERIA.filter((criterion) => row[PROTECTS_FIELD[criterion]]);

export const filterRequirements = <T extends { name: string, description: string | null, interestedParties: ReadonlyArray<{ id: string, name: string }> }>(
  rows: ReadonlyArray<T>,
  search: string,
  partyId: string = ANY_INTERESTED_PARTY,
): Array<T> =>
  rows.filter((row) => isOwedTo(row.interestedParties, partyId)
    && (includesFolded(row.name, search) || includesFolded(row.description, search) || namesInterestedParty(row.interestedParties, search)));

/** The reasons a requirement could never be broken, as codes the form translates. */
export const requirementFormErrors = (values: ProtectedCriteria & { interestedPartyIds: Array<string>, primaryAssetIds: Array<string>, businessValueCategoryIds: Array<string>, lossDriverIds: Array<string> }) => ({
  noInterestedParty: values.interestedPartyIds.length === 0,
  noCriterion: protectedCriteria(values).length === 0,
  noTarget: values.primaryAssetIds.length + values.businessValueCategoryIds.length === 0,
  noLossDriver: values.lossDriverIds.length === 0,
});
