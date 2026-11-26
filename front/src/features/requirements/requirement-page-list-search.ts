import { z } from 'zod';
import { SECTION_VIEWS } from '../primary-assets/primary-asset-page-list-search';

const sectionView = z.enum(SECTION_VIEWS).catch('list').default('list');

export const REQUIREMENT_PAGE_LIST_SEARCH_DEFAULTS = {
  targetsView: 'list',
  stakeView: 'list',
  scenariosView: 'list',
  partiesView: 'list',
} as const;

/** Each section of the page keeps its own view, so going back to the page puts every one back. */
export const requirementPageListSearchSchema = z.object({
  targetsView: sectionView,
  stakeView: sectionView,
  scenariosView: sectionView,
  partiesView: sectionView,
});
