import { z } from 'zod';
import { SECTION_VIEWS } from '../primary-assets/primary-asset-page-list-search';

const sectionView = z.enum(SECTION_VIEWS).catch('list').default('list');

export const INTERESTED_PARTY_PAGE_LIST_SEARCH_DEFAULTS = {
  requirementsView: 'list',
  stakeView: 'list',
  scenariosView: 'list',
} as const;

/** Each section of the page keeps its own view, so going back to the page puts every one back. */
export const interestedPartyPageListSearchSchema = z.object({
  requirementsView: sectionView,
  stakeView: sectionView,
  scenariosView: sectionView,
});
