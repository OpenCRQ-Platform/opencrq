import { includesFolded } from '@app/utils/text-fold';

export interface InterestedPartyRef {
  id: string,
  name: string,
}

/** The value of the party filter that keeps every row. */
export const ANY_INTERESTED_PARTY = 'all';

/** The parties of a requirement as one line, for a caption or a sentence. */
export const interestedPartiesText = (parties: ReadonlyArray<{ name: string }>): string =>
  parties.map((party) => party.name).join(', ');

export const namesInterestedParty = (parties: ReadonlyArray<{ name: string }>, search: string): boolean =>
  parties.some((party) => includesFolded(party.name, search));

export const isOwedTo = (parties: ReadonlyArray<{ id: string }>, partyId: string): boolean =>
  partyId === ANY_INTERESTED_PARTY || parties.some((party) => party.id === partyId);
