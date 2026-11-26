export const INTERESTED_PARTY_KINDS = [
  'customer',
  'prospect',
  'regulator',
  'partner',
  'supplier',
  'shareholder',
  'employee',
  'insurer',
  'other',
] as const;

export type InterestedPartyKind = typeof INTERESTED_PARTY_KINDS[number];
